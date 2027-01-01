import type { AntiBotOperation, AntiBotSettings, AppSettings, AttackProtectionSettings } from '@passflow/core';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type ConsentResource, type ConsentScopeMetadata, requiredResourceScopes } from '@/hooks/use-consent';
import type { DeviceError } from '@/types/device-errors';
import { classifyDeviceError, DeviceApiError } from '@/utils';
import { type ClaimDisclosure, readClaims, releasedEntries } from '@/utils/claim-disclosure';
import { devicePageBase } from '@/utils/device-page';
import { isText } from '@/utils/is-text';
import { riskIdHeaders, warmRiskAgents } from '@/utils/risk-ids';
import { usePassflow } from './use-passflow';

/**
 * The RFC 8628 verification flow, as a hook.
 *
 * ── The one rule the whole thing is built around ────────────────────────────
 * Signing in and approving are TWO ACTS, and this hook keeps them two. Proving
 * who you are (`/oidc/device/authenticate`) yields an approval ticket and
 * NOTHING else — no tokens, no session. Approving (`/oidc/device/approve`) is
 * what releases tokens to the waiting terminal, and it needs that ticket.
 *
 * The gap between them is not ceremony, it is RFC 8628 §5.4: an attacker can
 * start a device grant and walk a victim into approving it (STORM-2372). They
 * know the user_code — they created it — and the page is public, so they can
 * read its CSRF token too. Neither can be the authority for approval. Only the
 * ticket, held in this hook's memory and bound to the browser that actually
 * authenticated, can be.
 *
 * So: never collapse authenticate+approve into one call "for convenience".
 * Mode 1 puts both behind one TAP (see confirmWithPassword) — that is a UI
 * affordance and is fine, because the human still looked at the code first.
 * Mode 3 skips the tap entirely, which it earns by using an origin-bound
 * passkey; see the note on confirmWithPasskey.
 *
 * When the Passflow app the person logs in with requires a second factor, the
 * first ticket cannot approve: the server refuses it. The page asks for the
 * factor (`/oidc/device/second-factor`) and approves with the ticket that
 * answers, which records both.
 */

/** The UI the server resolved for this challenge. A closed set — the client does not choose. */
export type DeviceUIMode = 'consent' | 'full_login' | 'passkey';

/** What GET /oidc/device/info hands the page to render itself. */
export type DeviceVerifyInfo = {
  mode: DeviceUIMode;
  /** Absent for `passkey` mode, by design — see device_page.go. */
  user_code?: string;
  /** The app that asked for the code. */
  app_name: string;
  /** What approving gives access to; older servers send none. */
  resources?: ConsentResource[] | null;
  /** The scopes the token will hold, the defaults a resource adds included. */
  scopes?: string[] | null;
  /** One entry per scope, in the same order: how the consent screen names it. */
  scope_metadata?: ConsentScopeMetadata[] | null;
  csrf_token: string;
  methods: {
    password: boolean;
    passkey: boolean;
  };
  /**
   * Whether the Passflow app the person logs in with lets only humans sign in, and the check it asks for then; older
   * servers send neither.
   */
  bot_mode?: AppSettings['bot_mode'];
  anti_bot?: AntiBotSettings;
  /**
   * The public values of the browser risk providers that the Passflow app the person logs in with has on; absent when
   * none is on.
   */
  attack_protection?: AttackProtectionSettings;
  /**
   * The Passflow app the person logs in with. The page loads under it, so its security policy is that app's. It can
   * differ from the app that asked for the code.
   */
  app_id?: string;
  /** The claims the token will carry, before sign-in (a preview). Read with readClaims. */
  claims?: ClaimDisclosure[] | null;
};

/** The non-empty items of `info.scopes`, in order: the scopes the request asks for. */
const requestedScopes = (info: Pick<DeviceVerifyInfo, 'scopes'> | null): string[] =>
  Array.isArray(info?.scopes) ? info.scopes.filter(isText) : [];

/** The scopes with no switch before sign-in: `scope_metadata` items marked required, and required resource scopes. */
const infoRequiredScopes = (info: DeviceVerifyInfo): string[] => [
  ...new Set([
    ...(Array.isArray(info.scope_metadata) ? info.scope_metadata : [])
      .filter((item) => item?.required === true && isText(item.scope))
      .map((item) => item.scope),
    ...requiredResourceScopes(info),
  ]),
];

/** The requested scopes that are on: switched on by the person, or required by the server. */
const scopesOn = (
  info: Pick<DeviceVerifyInfo, 'scopes'> | null,
  granted: ReadonlySet<string>,
  required: readonly string[],
): string[] => requestedScopes(info).filter((scope) => granted.has(scope) || required.includes(scope));

/** A second factor the verification page can take. */
export type DeviceSecondFactorMethod = 'totp' | 'recovery_codes';

export type DeviceVerifyStatus =
  /** Asking the server what to render. */
  | 'loading'
  /** No code yet — show the entry form. */
  | 'code_entry'
  /** Info in hand; awaiting the user. */
  | 'ready'
  /** A call is in flight. */
  | 'working'
  /** A first factor proven; the Passflow app the person logs in with wants a second before anything can be approved. */
  | 'second_factor'
  /** Identity proven, ticket held, not yet approved. */
  | 'signed_in'
  /** Approved. The terminal has its tokens. */
  | 'done'
  /** The mode, or every sign-in method, is switched off. Terminal, and nothing approvable is rendered. */
  | 'refused'
  /** Terminal failure — bad/expired code, dead app. */
  | 'failed';

export type UseDeviceVerifyProps = {
  status: DeviceVerifyStatus;
  info: DeviceVerifyInfo | null;
  error: DeviceError | null;
  /** The email that authenticated, once one has. */
  email: string | null;
  /** Whether an approval ticket is held. */
  isAuthenticated: boolean;
  /** Whether a first-factor ticket is waiting for its second factor. */
  isSecondFactorPending: boolean;
  /** The second factors the server takes, once a sign-in owes one. */
  secondFactorMethods: DeviceSecondFactorMethod[];
  /**
   * How many digits the authenticator code has, when the server's sign-in answer said so (`totp_digits`: 6 or 8).
   * Absent: the server did not say, and the page must not assume a length.
   */
  secondFactorTotpDigits?: 6 | 8;
  /** Re-run the info lookup for a code typed by hand. */
  submitCode: (code: string) => void;
  /** Prove identity with a password. Does NOT approve. */
  signInWithPassword: (email: string, password: string) => Promise<void>;
  /** Prove identity with a passkey. Does NOT approve. */
  signInWithPasskey: () => Promise<void>;
  /** Approve, using the ticket already held. */
  approve: () => Promise<void>;
  /** One tap: prove identity, then approve. */
  confirmWithPassword: (email: string, password: string) => Promise<void>;
  /** Passkey ceremony then approve, with no tap in between. */
  confirmWithPasskey: () => Promise<void>;
  /**
   * Prove the second factor. Approves too when the act that asked for it was
   * an approval (consent's tap, the passkey mode); otherwise lands on signed_in.
   */
  submitSecondFactor: (method: DeviceSecondFactorMethod, code: string) => Promise<void>;
  /** Clear a recoverable error so the user can try again. */
  clearError: () => void;
  /** The scopes still on, in `info.scopes` order. Required scopes are always included. */
  grantedScopes: string[];
  /** Scopes with no switch: the info's required flags before sign-in, the sign-in answer's `required_scopes` after. */
  requiredScopes: string[];
  /** The disclosure on screen: the info's preview, then the sign-in answer's (it replaces the preview). */
  claims: ClaimDisclosure[];
  /**
   * Identity is proven and the page waits for an explicit Approve: a sign-in-only act landed on signed_in, or a
   * shortcut stopped because sign-in brought a scope or claim the person was not shown at the tap. Stays true through
   * the Approve call and a failed Approve. Cleared only by loading a code.
   */
  awaitsApproval: boolean;
  /** Info is loaded, it lists scopes, and none is on. Approve is disabled while true. */
  noScopeOn: boolean;
  /** Switch one scope on or off. A required scope does not change. Clears the last error. */
  toggleScope: (scope: string) => void;
};

/** Relative to the device page's own path. */
const DEVICE_ENDPOINTS = {
  info: '/info',
  authenticate: '/authenticate',
  approve: '/approve',
  passkeyStart: '/passkey/start',
  secondFactor: '/second-factor',
} as const;

const deviceUrl = (endpoint: string): string => `${devicePageBase(window.location.pathname)}${endpoint}`;

/** What /oidc/device/authenticate and /oidc/device/second-factor answer with. */
type DeviceSignInAnswer = {
  approval_ticket: string;
  email?: string;
  /** Read by nothing; typed for completeness. */
  device_mode?: DeviceUIMode;
  /** The Passflow app the person logs in with requires a second factor; this ticket cannot approve until one is given. */
  second_factor_required?: boolean;
  second_factor_methods?: string[];
  /** The length of the authenticator code, sent when the second factor includes `totp`. */
  totp_digits?: number;
  /** Present when no second factor is owed, and on the second-factor answer: it replaces the preview. */
  claims?: ClaimDisclosure[];
  /** Present with `claims`: the scopes the server grants whatever the page sends. */
  required_scopes?: string[];
};

/**
 * What a sign-in answer leads to: a second factor is owed, the page stops for an explicit Approve (the answer brought
 * a scope or claim the person was not shown at the tap, or no claims list), or the shortcut may approve.
 */
type DeviceSignInOutcome = 'second_factor' | 'review' | 'approve';

const SECOND_FACTOR_METHODS: readonly DeviceSecondFactorMethod[] = ['totp', 'recovery_codes'];

/** The factors the server offers that this page can take, in its order. */
const toSecondFactorMethods = (methods: string[] | undefined): DeviceSecondFactorMethod[] => {
  const known = (methods ?? []).filter((m): m is DeviceSecondFactorMethod =>
    SECOND_FACTOR_METHODS.includes(m as DeviceSecondFactorMethod),
  );
  return known.length > 0 ? known : ['totp'];
};

/** The code length the server names, when it is one an authenticator can have. Anything else counts as not said. */
const toTotpDigits = (digits: unknown): 6 | 8 | undefined => (digits === 6 || digits === 8 ? digits : undefined);

/** Read `user_code` off the URL — the QR encodes verification_uri_complete. */
const readUserCodeFromURL = (): string => new URLSearchParams(window.location.search).get('user_code') ?? '';

const isAppIdName = (name: string) => name.toLowerCase() === 'appid' || name.toLowerCase() === 'app_id';

/** The app the address names, read as the server reads it for the page's security policy: `appid` first, then `app_id`. */
const addressAppId = (): string => {
  const params = [...new URLSearchParams(window.location.search)];
  const first = (name: string) => params.find(([key]) => key.toLowerCase() === name)?.[1] ?? '';
  return first('appid') || first('app_id');
};

/** This page under the login app of this code, keeping the code, so a human check's script is allowed to load. */
const addressForApp = (appId: string, code: string): string => {
  const url = new URL(window.location.href);
  for (const key of [...url.searchParams.keys()]) if (isAppIdName(key)) url.searchParams.delete(key);
  url.searchParams.set('app_id', appId);
  url.searchParams.set('user_code', code);
  return url.toString();
};

/** A 403 for a missing or failed human check that names the check to pass: the one refusal a sign-in is sent again for. */
const isForcedCheck = (err: unknown): err is DeviceApiError & { antiBot: AntiBotSettings } =>
  err instanceof DeviceApiError &&
  err.status === 403 &&
  (err.reason === 'anti_bot_required' || err.reason === 'anti_bot_failed') &&
  Boolean(err.antiBot);

/**
 * Parse a device endpoint's response, turning any failure into a DeviceApiError
 * that carries the server's stable `reason`.
 */
const parseDeviceResponse = async <T>(res: Response): Promise<T> => {
  const body: unknown = await res.json().catch(() => ({}));
  const data = (body ?? {}) as Record<string, unknown>;

  if (!res.ok) {
    const antiBot = data.anti_bot as Partial<AntiBotSettings> | undefined;
    throw new DeviceApiError({
      reason: typeof data.reason === 'string' ? data.reason : '',
      code: typeof data.error === 'string' ? data.error : '',
      status: res.status,
      description: typeof data.error_description === 'string' ? data.error_description : '',
      antiBot: typeof antiBot?.provider === 'string' ? (antiBot as AntiBotSettings) : undefined,
    });
  }
  return data as T;
};

export const useDeviceVerify = (): UseDeviceVerifyProps => {
  const [status, setStatus] = useState<DeviceVerifyStatus>('loading');
  const [info, setInfo] = useState<DeviceVerifyInfo | null>(null);
  const [error, setError] = useState<DeviceError | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [userCode, setUserCode] = useState<string>(() => readUserCodeFromURL());

  /**
   * The approval ticket. A ref, not state: it is an authorization handle, so it
   * must be readable synchronously by the call that follows the one that earned
   * it. `confirmWithPassword` authenticates and approves back-to-back within a
   * single event; a state read there would still be null, and the approve would
   * be refused for no reason a user could understand.
   */
  const ticketRef = useRef<string | null>(null);

  /**
   * The first-factor ticket, while the Passflow app the person logs in with
   * still wants a second. Kept apart from ticketRef because it cannot approve,
   * so isAuthenticated must not claim a sign-in the approval would refuse.
   */
  const firstFactorTicketRef = useRef<string | null>(null);
  /** Whether the act that asked for the second factor was an approval. */
  const approveAfterSecondFactorRef = useRef(false);
  const [secondFactorMethods, setSecondFactorMethods] = useState<DeviceSecondFactorMethod[]>([]);
  const [secondFactorTotpDigits, setSecondFactorTotpDigits] = useState<6 | 8 | undefined>(undefined);

  /** The scopes switched on. A required scope is on whether or not it is here. */
  const [granted, setGranted] = useState<Set<string>>(() => new Set());
  const [required, setRequired] = useState<string[]>([]);
  const [claims, setClaims] = useState<ClaimDisclosure[]>([]);
  const [awaitsApproval, setAwaitsApproval] = useState(false);

  /** Guards against setting state after unmount, and against double-fires. */
  const activeRef = useRef(true);
  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
    };
  }, []);

  const csrf = info?.csrf_token ?? '';

  const grantedScopes = useMemo(() => scopesOn(info, granted, required), [info, granted, required]);
  const noScopeOn = Boolean(info && requestedScopes(info).length > 0 && grantedScopes.length === 0);

  /**
   * Every back-channel POST: same-origin, JSON, the challenge's CSRF token, and
   * the user_code that scopes it.
   */
  const post = useCallback(
    async <T>(endpoint: string, body: Record<string, unknown>, headers: Record<string, string> = {}): Promise<T> => {
      const res = await fetch(deviceUrl(endpoint), {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Passflow-CSRF': csrf,
          ...headers,
        },
        body: JSON.stringify({ ...body, user_code: userCode }),
      });
      return parseDeviceResponse<T>(res);
    },
    [csrf, userCode],
  );

  /**
   * The human check a sign-in must carry, as its header. The page has no app settings of its own: when the
   * Passflow app the person logs in with only lets humans sign in, the info names its bot mode and check. A check the
   * server's refusal named (`forced`) is run whatever the bot mode. A check that cannot give a value is the server's
   * `anti_bot_failed`, so it reads the same as one the server refused.
   */
  const passflow = usePassflow();
  const botMode = info?.bot_mode;
  const antiBotSettings = info?.anti_bot;
  const antiBotHeaders = useCallback(
    async (operation: AntiBotOperation, forced?: AntiBotSettings): Promise<Record<string, string>> => {
      if (!forced && botMode !== 'human_only') return {};
      let value: string | undefined;
      try {
        value = await passflow.antiBotToken({
          operation,
          settings: forced ? { bot_mode: 'human_only', anti_bot: forced } : { bot_mode: botMode, anti_bot: antiBotSettings },
          device: { userCode, csrfToken: csrf },
        });
      } catch (err) {
        throw new DeviceApiError({
          reason: 'anti_bot_failed',
          code: '',
          status: 0,
          description: err instanceof Error ? err.message : String(err),
        });
      }
      return value ? { 'X-Passflow-Anti-Bot': value } : {};
    },
    [passflow, botMode, antiBotSettings, userCode, csrf],
  );

  // The page sends its sign-in itself, so it adds the risk providers' ids the info lists.
  const riskSettings = info?.attack_protection;
  useEffect(() => warmRiskAgents(riskSettings), [riskSettings]);

  /**
   * `POST /oidc/device/authenticate`, for a password or a passkey, with the risk providers' ids. When the server's
   * attack protection refuses it for a human check it names, it goes once more with a value for that check and fresh
   * ids; a passkey's assertion is not used up by that refusal, so the same body goes again. A second refusal is thrown.
   */
  const authenticate = useCallback(
    async (body: Record<string, unknown>): Promise<DeviceSignInAnswer> => {
      const send = async (forced?: AntiBotSettings) => {
        const [antiBot, risk] = await Promise.all([antiBotHeaders('device.authenticate', forced), riskIdHeaders(riskSettings)]);
        return post<DeviceSignInAnswer>(DEVICE_ENDPOINTS.authenticate, body, { ...antiBot, ...risk });
      };
      try {
        return await send();
      } catch (err) {
        if (!isForcedCheck(err)) throw err;
        return send(err.antiBot);
      }
    },
    [post, antiBotHeaders, riskSettings],
  );

  // ── Load what to render ───────────────────────────────────────────────────
  /** `reason`: why the page loads the same code again. It stays on the screen. */
  const loadInfo = useCallback(async (code: string, reason: DeviceError | null = null) => {
    // A new code starts a new disclosure: nothing chosen, shown or awaited for the last one carries over.
    const resetFor = (data: DeviceVerifyInfo | null) => {
      setGranted(new Set(requestedScopes(data)));
      setRequired(data ? infoRequiredScopes(data) : []);
      setClaims(readClaims(data?.claims));
      setAwaitsApproval(false);
      // A sign-in for the last code cannot approve this one.
      ticketRef.current = null;
      firstFactorTicketRef.current = null;
      approveAfterSecondFactorRef.current = false;
    };
    resetFor(null);
    if (!code) {
      setStatus('code_entry');
      setError(null);
      return;
    }
    setStatus('loading');
    setError(reason);
    try {
      const res = await fetch(`${deviceUrl(DEVICE_ENDPOINTS.info)}?user_code=${encodeURIComponent(code)}`, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const data = await parseDeviceResponse<DeviceVerifyInfo>(res);
      if (!activeRef.current) return;
      // The server sets the page's security policy from the app the address names. Under another app, or none, a
      // human check's script is refused, so the page loads again under the login app of this code.
      if (data.app_id && data.app_id !== addressAppId()) {
        window.location.replace(addressForApp(data.app_id, code));
        return;
      }
      resetFor(data);
      setInfo(data);
      // With no method listed there is no way to sign in here. Nobody is signed in yet: a new code drops the ticket.
      setStatus(data.methods.password || data.methods.passkey ? 'ready' : 'refused');
    } catch (err) {
      const classified = classifyDeviceError(err);
      if (classified.detail) {
        console.error('[passflow] device verification:', classified.detail, err);
      }
      if (!activeRef.current) return;

      // `code_required` is not a failure — it is the code entry form.
      if (classified.type === 'code_required') {
        setError(null);
        setStatus('code_entry');
        return;
      }
      setError(classified);
      // A disabled mode gets its own terminal state so the page can render a
      // refusal with NOTHING approvable on it. A bad or dead code lands on the
      // entry form, where the remedy (type it again) actually lives.
      setStatus(classified.type === 'mode_disabled' ? 'refused' : 'failed');
    }
  }, []);

  /**
   * Record a failure: classified for the user, logged in full for us.
   *
   * This is the ONLY place a failure becomes user-visible, which is what makes
   * "no technical string reaches the screen" checkable rather than aspirational.
   */
  const fail = useCallback(
    (err: unknown, terminal: DeviceVerifyStatus | null = null) => {
      const classified = classifyDeviceError(err);
      // The detail the user must never read, kept exactly where a developer will
      // look for it first.
      if (classified.detail) {
        console.error('[passflow] device verification:', classified.detail, err);
      }
      if (!activeRef.current) return;
      // Only the method that was tried may be off: the server says which are left.
      if (classified.type === 'mode_disabled') {
        void loadInfo(userCode, classified);
        return;
      }
      setError(classified);
      if (terminal) {
        setStatus(terminal);
        return;
      }
      setStatus(firstFactorTicketRef.current ? 'second_factor' : ticketRef.current ? 'signed_in' : 'ready');
    },
    [loadInfo, userCode],
  );

  useEffect(() => {
    void loadInfo(userCode);
  }, [loadInfo, userCode]);

  const submitCode = useCallback((code: string) => {
    setUserCode(code.trim());
  }, []);

  // ── Prove identity. Yields a ticket; approves nothing. ────────────────────
  /**
   * Take what a sign-in answer discloses. True when the page must stop for an explicit Approve: it now shows something
   * the person did not see at the tap, or the answer has no claims list, so what the token carries is unknown.
   */
  const takeDisclosure = useCallback(
    (answer: DeviceSignInAnswer): boolean => {
      const nextRequired = (answer.required_scopes ?? []).filter(isText);
      const nextClaims = readClaims(answer.claims);
      setRequired(nextRequired);
      setClaims(nextClaims);
      const nextScopes = scopesOn(info, granted, nextRequired);
      const shown = releasedEntries(claims, grantedScopes);
      return (
        !Array.isArray(answer.claims) ||
        nextScopes.some((scope) => !grantedScopes.includes(scope)) ||
        releasedEntries(nextClaims, nextScopes).some((entry) => !shown.includes(entry))
      );
    },
    [info, granted, claims, grantedScopes],
  );

  /** Hold the ticket an authentication earned, and say what the answer leads to. */
  const holdTicket = useCallback(
    (res: DeviceSignInAnswer): DeviceSignInOutcome => {
      if (res.second_factor_required) {
        firstFactorTicketRef.current = res.approval_ticket;
        ticketRef.current = null;
        if (activeRef.current) {
          setSecondFactorMethods(toSecondFactorMethods(res.second_factor_methods));
          setSecondFactorTotpDigits(toTotpDigits(res.totp_digits));
        }
        // No claims yet: the second-factor answer carries them.
        return 'second_factor';
      }
      firstFactorTicketRef.current = null;
      ticketRef.current = res.approval_ticket;
      return takeDisclosure(res) ? 'review' : 'approve';
    },
    [takeDisclosure],
  );

  /** Identity is proven and the page waits for the person's explicit Approve. */
  const awaitApproval = useCallback(() => {
    if (!activeRef.current) return;
    setAwaitsApproval(true);
    setStatus('signed_in');
  }, []);

  const authenticatePassword = useCallback(
    async (emailValue: string, password: string): Promise<DeviceSignInOutcome> => {
      const res = await authenticate({ method: 'password', email: emailValue, password });
      const outcome = holdTicket(res);
      if (activeRef.current) setEmail(res.email ?? emailValue);
      return outcome;
    },
    [authenticate, holdTicket],
  );

  const authenticatePasskey = useCallback(async (): Promise<DeviceSignInOutcome> => {
    // Thrown as a DOMException so it travels the same road as every real
    // WebAuthn failure and lands on the same classified copy — rather than
    // becoming a second, parallel way for this page to describe a passkey
    // problem, which is how the copy drifts.
    if (typeof window === 'undefined' || !window.PublicKeyCredential) {
      throw new DOMException('this browser does not implement PublicKeyCredential', 'NotSupportedError');
    }

    const start = await post<{ passkey_challenge_id: string; publicKey: PublicKeyCredentialRequestOptionsJSON }>(
      DEVICE_ENDPOINTS.passkeyStart,
      {},
      await antiBotHeaders('device.passkey.start'),
    );

    // The SDK's existing WebAuthn primitive, not a hand-rolled base64url dance.
    // @simplewebauthn/browser (v14, the same copy @passflow/core uses) takes the
    // server's JSON options as-is. Loaded on demand: only this branch needs it.
    const { startAuthentication } = await import('@simplewebauthn/browser');
    const assertion = await startAuthentication({ optionsJSON: start.publicKey });

    // A value is accepted once: the sign-in that follows the start needs its own.
    const res = await authenticate({
      method: 'passkey',
      passkey_challenge_id: start.passkey_challenge_id,
      passkey_data: assertion,
    });
    const outcome = holdTicket(res);
    if (activeRef.current) setEmail(res.email ?? null);
    return outcome;
  }, [post, authenticate, holdTicket, antiBotHeaders]);

  // ── The act that releases tokens ──────────────────────────────────────────
  /**
   * Every approve goes through here: the explicit Approve, the one tap, the passkey confirm and the second factor
   * after either. An info that lists no scopes sends none: the server then grants every requested scope.
   */
  const approveWithTicket = useCallback(async (): Promise<void> => {
    await post(DEVICE_ENDPOINTS.approve, {
      approval_ticket: ticketRef.current,
      granted_scopes: requestedScopes(info).length > 0 ? grantedScopes : undefined,
    });
    if (!activeRef.current) return;
    setStatus('done');
  }, [post, info, grantedScopes]);

  const signInWithPassword = useCallback(
    async (emailValue: string, password: string) => {
      setStatus('working');
      setError(null);
      try {
        const outcome = await authenticatePassword(emailValue, password);
        if (!activeRef.current) return;
        approveAfterSecondFactorRef.current = false;
        if (outcome === 'second_factor') setStatus('second_factor');
        else awaitApproval();
      } catch (err) {
        fail(err);
      }
    },
    [authenticatePassword, awaitApproval, fail],
  );

  const signInWithPasskey = useCallback(async () => {
    setStatus('working');
    setError(null);
    try {
      const outcome = await authenticatePasskey();
      if (!activeRef.current) return;
      approveAfterSecondFactorRef.current = false;
      if (outcome === 'second_factor') setStatus('second_factor');
      else awaitApproval();
    } catch (err) {
      fail(err);
    }
  }, [authenticatePasskey, awaitApproval, fail]);

  const approve = useCallback(async () => {
    setStatus('working');
    setError(null);
    try {
      await approveWithTicket();
    } catch (err) {
      fail(err);
    }
  }, [approveWithTicket, fail]);

  /**
   * Mode 1's single tap: prove identity, then approve. The form stays editable after a failed approve, so every tap
   * signs in again: a kept ticket could approve as another account than the one entered.
   *
   * Two calls behind one button is the affordance; it is NOT a collapse of the
   * §5.4 check. The check is that a human read the code and chose to proceed,
   * and that is exactly what the tap is.
   */
  const confirmWithPassword = useCallback(
    async (emailValue: string, password: string) => {
      setStatus('working');
      setError(null);
      ticketRef.current = null;
      try {
        const outcome = await authenticatePassword(emailValue, password);
        if (outcome === 'second_factor') {
          approveAfterSecondFactorRef.current = true;
          if (activeRef.current) setStatus('second_factor');
          return;
        }
        if (outcome === 'review') {
          awaitApproval();
          return;
        }
        await approveWithTicket();
      } catch (err) {
        fail(err);
      }
    },
    [authenticatePassword, awaitApproval, approveWithTicket, fail],
  );

  /**
   * Passkey then approve, with nothing in between.
   *
   * For Mode 3 this runs on load, with no user gesture, and both halves of that
   * are deliberate:
   *  - WebAuthn L3's get() carries no transient-activation requirement (unlike
   *    create()), so firing on load is legal. The phone's own biometric prompt
   *    IS the interaction; a button first would add a step that protects nothing.
   *  - No §5.4 confirm follows, because a passkey is origin-bound: the
   *    authenticator scopes the assertion to this origin, so it cannot be
   *    produced on an attacker's page or replayed to one. There is no phished
   *    approval to catch and so nothing for the human to compare.
   */
  const confirmWithPasskey = useCallback(async () => {
    setStatus('working');
    setError(null);
    ticketRef.current = null;
    try {
      const outcome = await authenticatePasskey();
      if (outcome === 'second_factor') {
        approveAfterSecondFactorRef.current = true;
        if (activeRef.current) setStatus('second_factor');
        return;
      }
      if (outcome === 'review') {
        awaitApproval();
        return;
      }
      await approveWithTicket();
    } catch (err) {
      fail(err);
    }
  }, [authenticatePasskey, awaitApproval, approveWithTicket, fail]);

  /**
   * The second factor, for a sign-in whose app requires one. The server checks
   * the code for the user the first ticket names and answers with a ticket
   * recording both factors, which is the one that can approve.
   *
   * It approves straight away when the act that asked for the factor was
   * itself an approval: consent's tap, or the passkey mode, which has none.
   */
  const submitSecondFactor = useCallback(
    async (method: DeviceSecondFactorMethod, code: string) => {
      setStatus('working');
      setError(null);
      try {
        const res = await post<DeviceSignInAnswer>(DEVICE_ENDPOINTS.secondFactor, {
          approval_ticket: firstFactorTicketRef.current,
          method,
          code,
        });
        ticketRef.current = res.approval_ticket;
        firstFactorTicketRef.current = null;
        const stop = takeDisclosure(res);
        if (approveAfterSecondFactorRef.current && !stop) {
          await approveWithTicket();
          return;
        }
        awaitApproval();
      } catch (err) {
        fail(err);
      }
    },
    [post, takeDisclosure, approveWithTicket, awaitApproval, fail],
  );

  const clearError = useCallback(() => setError(null), []);

  const toggleScope = useCallback(
    (scope: string) => {
      if (required.includes(scope)) return;
      setGranted((prev) => {
        const next = new Set(prev);
        if (next.has(scope)) next.delete(scope);
        else next.add(scope);
        return next;
      });
      setError(null);
    },
    [required],
  );

  return {
    status,
    info,
    error,
    email,
    isAuthenticated: ticketRef.current !== null,
    isSecondFactorPending: firstFactorTicketRef.current !== null,
    secondFactorMethods,
    secondFactorTotpDigits,
    submitCode,
    signInWithPassword,
    signInWithPasskey,
    approve,
    confirmWithPassword,
    confirmWithPasskey,
    submitSecondFactor,
    clearError,
    grantedScopes,
    requiredScopes: required,
    claims,
    awaitsApproval,
    noScopeOn,
    toggleScope,
  };
};
