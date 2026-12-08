import {
  type AttackProtectionSettings,
  CASTLE_REQUEST_TOKEN_HEADER_KEY,
  FINGERPRINT_EVENT_HEADER_KEY,
  type RiskIdContext,
  STYTCH_TELEMETRY_HEADER_KEY,
} from '@passflow/core';
import { importCastle } from './import-castle';
import { importUrl } from './import-url';
import { forgetScriptLoad, loadScriptOnce } from './load-script';

/** The longest a sign-in waits for one provider's id. Past it the request goes without that id. */
export const RISK_ID_TIMEOUT_MS = 3_000;

/** Fingerprint's JS agent, as an ES module from its CDN, for one public key. */
export const fingerprintAgentUrl = (publicKey: string) => `https://fpjscdn.net/v4/${encodeURIComponent(publicKey)}`;

/** Stytch's device fingerprinting script, which defines `window.GetTelemetryID`. */
export const STYTCH_TELEMETRY_SCRIPT_SRC = 'https://elements.stytch.com/telemetry.js';

type FingerprintAgent = { get: () => Promise<{ event_id?: unknown }> };
type FingerprintModule = { start: (options: { region?: string }) => FingerprintAgent | Promise<FingerprintAgent> };
type CastleAgent = { createRequestToken: () => PromiseLike<string> };
type StytchGlobals = { GetTelemetryID?: (options: { publicToken: string }) => Promise<unknown> };

const STYTCH_SCRIPT_KEY = 'risk:stytch';

const stytchGlobals = (): StytchGlobals => window as unknown as StytchGlobals;

const fingerprintAgents = new Map<string, Promise<FingerprintAgent>>();
const castleAgents = new Map<string, Promise<CastleAgent>>();

/** Forgets loaded agents, as a new page does. For tests, which share one page. */
export const forgetRiskAgents = () => {
  fingerprintAgents.clear();
  castleAgents.clear();
  forgetScriptLoad(STYTCH_SCRIPT_KEY);
};

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The risk provider did not answer in time')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

/** The agent for one public key and region, loaded once per page. A failed load is forgotten. */
const fingerprintAgent = (publicKey: string, region: string): Promise<FingerprintAgent> => {
  const key = `${publicKey}|${region}`;
  const existing = fingerprintAgents.get(key);
  if (existing) return existing;
  const loading = importUrl(fingerprintAgentUrl(publicKey)).then((module) =>
    // An empty region is the vendor's default.
    (module as FingerprintModule).start({ region: region || undefined }),
  );
  fingerprintAgents.set(key, loading);
  loading.catch(() => {
    if (fingerprintAgents.get(key) === loading) fingerprintAgents.delete(key);
  });
  return loading;
};

/** Castle configured with one publishable key, once per page. A failed load is forgotten. */
const castleAgent = (publishableKey: string): Promise<CastleAgent> => {
  const existing = castleAgents.get(publishableKey);
  if (existing) return existing;
  const loading = importCastle().then((castle) => castle.configure({ pk: publishableKey }));
  castleAgents.set(publishableKey, loading);
  loading.catch(() => {
    if (castleAgents.get(publishableKey) === loading) castleAgents.delete(publishableKey);
  });
  return loading;
};

const loadStytch = () =>
  loadScriptOnce(STYTCH_SCRIPT_KEY, STYTCH_TELEMETRY_SCRIPT_SRC, () => typeof stytchGlobals().GetTelemetryID === 'function', {
    passflowRisk: 'stytch',
  });

const nonEmpty = (value: unknown, provider: string): string => {
  if (typeof value !== 'string' || value === '') throw new Error(`The ${provider} agent gave no id`);
  return value;
};

const freshId = async (context: RiskIdContext): Promise<string> => {
  if (context.provider === 'fingerprint') {
    const agent = await fingerprintAgent(context.publicKey, context.region);
    return nonEmpty((await agent.get()).event_id, 'fingerprint');
  }
  if (context.provider === 'castle') {
    const agent = await castleAgent(context.publishableKey);
    return nonEmpty(await agent.createRequestToken(), 'castle');
  }
  await loadStytch();
  const getTelemetryId = stytchGlobals().GetTelemetryID;
  if (!getTelemetryId) throw new Error('The stytch script loaded without GetTelemetryID');
  return nonEmpty(await getTelemetryId({ publicToken: context.publicToken }), 'stytch');
};

/**
 * Given to core's `setRiskIdProvider`: a fresh id for one request from the provider's browser agent, loaded on first
 * use from the vendor's CDN or, for Castle, from its npm package as a separate chunk. Rejects when the agent fails or does not answer within {@link RISK_ID_TIMEOUT_MS}; core
 * then sends the request without that id.
 */
export const riskIdFor = (context: RiskIdContext): Promise<string> => withTimeout(freshId(context), RISK_ID_TIMEOUT_MS);

/** Starts loading the agents the settings list, so the first sign-in does not wait for the load. Never rejects. */
export const warmRiskAgents = (settings: AttackProtectionSettings | undefined) => {
  if (settings?.fingerprint) {
    fingerprintAgent(settings.fingerprint.public_key, settings.fingerprint.region).catch(() => undefined);
  }
  if (settings?.stytch) loadStytch().catch(() => undefined);
  if (settings?.castle) castleAgent(settings.castle.publishable_key).catch(() => undefined);
};

/** The risk headers for a request core does not send itself: one per listed provider that answered in time. */
export const riskIdHeaders = async (settings: AttackProtectionSettings | undefined): Promise<Record<string, string>> => {
  const asked: Array<Promise<[string, string]>> = [];
  if (settings?.fingerprint) {
    const { public_key: publicKey, region } = settings.fingerprint;
    asked.push(
      riskIdFor({ provider: 'fingerprint', publicKey, region, operation: 'sign-in' }).then((id) => [
        FINGERPRINT_EVENT_HEADER_KEY,
        id,
      ]),
    );
  }
  if (settings?.stytch) {
    const publicToken = settings.stytch.public_token;
    asked.push(
      riskIdFor({ provider: 'stytch', publicToken, operation: 'sign-in' }).then((id) => [STYTCH_TELEMETRY_HEADER_KEY, id]),
    );
  }
  if (settings?.castle) {
    const publishableKey = settings.castle.publishable_key;
    asked.push(
      riskIdFor({ provider: 'castle', publishableKey, operation: 'sign-in' }).then((id) => [
        CASTLE_REQUEST_TOKEN_HEADER_KEY,
        id,
      ]),
    );
  }
  const answered = await Promise.allSettled(asked);
  return Object.fromEntries(answered.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])));
};
