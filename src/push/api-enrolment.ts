import {
  type Passflow,
  parseUpgradeChallenge,
  TokenDeliveryMode,
  type TwoFactorTrustedDevice,
  type UpgradeChallenge,
} from '@passflow/core';
import { setupErrorMessageFrom } from '@/utils/auth-error';
import { hasCookieSessionEnded } from '@/utils/session-ended';
import type { DeviceProofSigner } from './core-bridge';
import { hostedPushRequest, type PushHttpAnswer, pushErrorId, pushRequest } from './transport';

const APP_SETTINGS_PATH = '/app/settings';
const DEVICE_CHALLENGE_PATH = '/auth/device/challenge';
const PUSH_DEVICE_PATH = '/user/device/push';
const TRUSTED_DEVICES_PATH = '/v2/user/2fa/trusted-devices';

const PUSH_DEVICE_URL = /^[^?#]*\/user\/device\/push(?:[?#]|$)/;

/** Whether the path of `url` ends with the push enrolment route. */
export const isPushEnrolmentUrl = (url: string): boolean => PUSH_DEVICE_URL.test(url);

const ERROR_STEP_UP_REQUIRED = 'error.2fa.push.step_up_required';
const ERROR_METHOD_NOT_ENABLED = 'error.2fa.method.not_enabled';
const ERROR_NOT_CONFIGURED = 'error.2fa.push.not_configured';
const ERROR_EMAIL_REQUIRED = 'error.2fa.push.email_required';
const ERROR_SUBSCRIPTION_INVALID = 'error.2fa.push.subscription.invalid';
const ERROR_DEVICE_LIMIT = 'error.2fa.push.device_limit';
const ERROR_DEVICE_ID_REQUIRED = 'error.device.id.required';
const ERROR_DEVICE_KEY_REQUIRED = 'error.device.key.required';
const ERROR_DEVICE_PROOF_INVALID = 'error.device.proof.invalid';
const ERROR_DEVICE_KEY_REUSED = 'error.device.key.reused';
const ERROR_DEVICE_DETACHED = 'error.device.is.detached';

const CANNOT_ENROL_ERRORS = new Set([
  ERROR_DEVICE_ID_REQUIRED,
  ERROR_DEVICE_KEY_REQUIRED,
  ERROR_DEVICE_PROOF_INVALID,
  ERROR_DEVICE_KEY_REUSED,
  ERROR_DEVICE_DETACHED,
]);

const DEFAULT_STEP_UP_ACR = '2';
const DEFAULT_STEP_UP_MAX_AGE = 600;

/** The app's VAPID public key, or undefined when push approvals are off for the app or settings can't be read. */
export const readVapidKey = async (passflow: Passflow): Promise<string | undefined> => {
  try {
    const settings = (
      passflow.hostedSession
        ? (await hostedPushRequest(passflow, 'GET', APP_SETTINGS_PATH)).body
        : await passflow.getAppSettings()
    ) as { push?: { webpush_vapid_public_key?: unknown } } | undefined;
    const key = settings?.push?.webpush_vapid_public_key;
    return typeof key === 'string' && key.length > 0 ? key : undefined;
  } catch {
    return undefined;
  }
};

/** The user's trusted devices, or undefined when the list can't be read. With a hosted session it opens no step-up. */
export const readTrustedDevices = async (passflow: Passflow): Promise<TwoFactorTrustedDevice[] | undefined> => {
  if (!passflow.hostedSession) return passflow.getTrustedDevices().catch(() => undefined);
  const { status, body } = await hostedPushRequest(passflow, 'GET', TRUSTED_DEVICES_PATH);
  const devices = body.devices ?? [];
  return status === 200 && Array.isArray(devices) ? devices : undefined;
};

/** Why nothing may be sent for the person signed in now; without `error` the page is leaving for sign-in. */
export type PushRefusal = { error?: string };

export type PushEnrolResult =
  | { kind: 'enrolled' }
  /** `check` refused: nothing was registered. */
  | ({ kind: 'refused' } & PushRefusal)
  /** `challenge` is the server's own, with a hosted session only: its factor list and its fresh sign-in mark count. */
  | { kind: 'step-up'; acrValues: string; maxAge: number; challenge?: UpgradeChallenge }
  | { kind: 'cannot-enrol' }
  /** The app is not set up for this page, so trying again cannot help. */
  | { kind: 'setup' }
  | { kind: 'not-enabled' }
  | { kind: 'email-required' }
  | { kind: 'subscription-invalid' }
  | { kind: 'device-limit' }
  | { kind: 'rate-limited' }
  /** Cookie apps only: the access cookie has expired, so refresh the session and enrol again. */
  | { kind: 'session-expired' }
  | { kind: 'failed' };

const challengeOf = (answer: PushHttpAnswer) =>
  parseUpgradeChallenge(answer.status, (name) => answer.headers?.get(name), answer.body);

const stepUpFrom = (answer: PushHttpAnswer, hosted: boolean): PushEnrolResult => {
  const challenge = challengeOf(answer);
  return {
    kind: 'step-up',
    acrValues: challenge?.acrValues ?? DEFAULT_STEP_UP_ACR,
    maxAge: challenge?.maxAge ?? DEFAULT_STEP_UP_MAX_AGE,
    ...(hosted && challenge && { challenge }),
  };
};

const resultOf = (answer: PushHttpAnswer, hosted: boolean): PushEnrolResult => {
  if (answer.status === 204 || answer.status === 200) return { kind: 'enrolled' };
  if (hosted && challengeOf(answer)) return stepUpFrom(answer, hosted);
  const errorId = pushErrorId(answer);
  if (answer.status === 403 && errorId === ERROR_STEP_UP_REQUIRED) return stepUpFrom(answer, hosted);
  if (setupErrorMessageFrom(answer.body.error)) return { kind: 'setup' };
  if (errorId && CANNOT_ENROL_ERRORS.has(errorId)) return { kind: 'cannot-enrol' };
  if (errorId === ERROR_METHOD_NOT_ENABLED || errorId === ERROR_NOT_CONFIGURED || answer.status === 501) {
    return { kind: 'not-enabled' };
  }
  if (errorId === ERROR_EMAIL_REQUIRED) return { kind: 'email-required' };
  if (errorId === ERROR_SUBSCRIPTION_INVALID) return { kind: 'subscription-invalid' };
  if (errorId === ERROR_DEVICE_LIMIT) return { kind: 'device-limit' };
  if (answer.status === 429) return { kind: 'rate-limited' };
  return { kind: 'failed' };
};

/**
 * Turns sign-in approvals off on one of the user's devices: the server drops its push subscription, its device key and
 * trust stay. Rejects with the server's error.
 */
export const turnOffDevicePush = async (passflow: Passflow, deviceId: string): Promise<void> => {
  await passflow.removeTrustedDevicePush(deviceId);
};

/** A device challenge answer without a challenge: a mapped server error, or this browser can't enrol. */
const challengeFailure = (answer: PushHttpAnswer, hosted: boolean): PushEnrolResult =>
  answer.status >= 200 && answer.status < 300 ? { kind: 'cannot-enrol' } : resultOf(answer, hosted);

/**
 * Registers this browser's push subscription for sign-in approvals: a one-use device challenge, a `push_enrol` proof over
 * it, then `PUT /user/device/push`. With a hosted session `check`, which must not throw, runs right before the PUT and can
 * refuse it. In a cookie app's tab whose session has ended it sends nothing and fails. Never throws; every answer maps to
 * a result.
 */
export const enrolPush = async (
  passflow: Passflow,
  subscription: PushSubscriptionJSON,
  applicationServerKey: string,
  sign: DeviceProofSigner,
  check: () => Promise<PushRefusal | undefined>,
): Promise<PushEnrolResult> => {
  if (hasCookieSessionEnded(passflow)) return { kind: 'failed' };
  const hosted = passflow.hostedSession !== undefined;
  const challengeAnswer = await (hosted ? hostedPushRequest : pushRequest)(passflow, 'POST', DEVICE_CHALLENGE_PATH, {});
  const challenge = challengeAnswer.body.challenge;
  if (typeof challenge !== 'string' || challenge.length === 0) return challengeFailure(challengeAnswer, hosted);

  const proof = await sign('push_enrol', challenge);
  if (!proof) return { kind: 'cannot-enrol' };

  const body = {
    subscription: {
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.keys?.p256dh, auth: subscription.keys?.auth },
    },
    application_server_key: applicationServerKey,
    proof,
  };
  if (hosted) {
    const refusal = await check();
    if (refusal) return { kind: 'refused', ...refusal };
    return resultOf(await hostedPushRequest(passflow, 'PUT', PUSH_DEVICE_PATH, body), hosted);
  }

  if (passflow.getDeliveryMode() === TokenDeliveryMode.Cookie) {
    if (hasCookieSessionEnded(passflow)) return { kind: 'failed' };
    const answer = await pushRequest(passflow, 'PUT', PUSH_DEVICE_PATH, body, { 'X-Passflow-CSRF': '1' });
    const result = resultOf(answer, hosted);
    return answer.status === 401 && result.kind === 'failed' ? { kind: 'session-expired' } : result;
  }

  let accessToken: string | undefined;
  try {
    accessToken = (await passflow.getTokensWithRefresh())?.access_token;
  } catch {
    accessToken = undefined;
  }

  const answer = await pushRequest(
    passflow,
    'PUT',
    PUSH_DEVICE_PATH,
    body,
    accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
  );
  return resultOf(answer, hosted);
};
