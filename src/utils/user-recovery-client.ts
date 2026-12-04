/**
 * A small client for the server's two-factor recovery routes, called by an
 * administrator on behalf of a user who lost their second factor.
 *
 * The administrator's token is held by the admin application, not by the SDK's
 * `Passflow` instance, so the caller supplies `getAccessToken`. Every call is a
 * POST to `/admin/users/{id}/2fa/recovery/...` with that token as a Bearer token.
 *
 * **Admin consoles only.** Use it only in an operator's own admin console,
 * behind the operator's admin sign-in. Never put it in an end-user app: the
 * admin token must never reach an end user's browser.
 */

/** A reset link was created. The link itself is a live credential and is never handed to the UI. */
export type UserRecoveryResetLink = { expires_at: string; email_sent: boolean };
export type UserRecoveryCleared = { email_sent: boolean };
export type UserRecoveryBypassCode = { code: string; expires_at: string; email_sent: boolean };

export type UserRecoveryClient = {
  sendResetLink: (userId: string, appId: string) => Promise<UserRecoveryResetLink>;
  clearSecondFactors: (userId: string) => Promise<UserRecoveryCleared>;
  issueBypassCode: (userId: string) => Promise<UserRecoveryBypassCode>;
};

export type UserRecoveryClientOptions = {
  /** The server origin, e.g. `https://auth.example.com`. */
  url: string;
  getAccessToken: () => string | undefined | Promise<string | undefined>;
  /** Defaults to `globalThis.fetch`. */
  fetch?: typeof fetch;
};

export const USER_RECOVERY_STEP_UP_REQUIRED_ERROR_ID = 'error.2fa.recovery.step_up_required';
export const USER_RECOVERY_RATE_LIMITED_ERROR_ID = 'error.2fa.recovery.rate_limited';
export const USER_RECOVERY_AUDIT_LOG_MISSING_ERROR_ID = 'error.2fa.recovery.audit_log_missing';

/** A non-2xx answer from a recovery route. */
export class UserRecoveryError extends Error {
  readonly status: number;
  readonly id?: string;
  /** Seconds to wait, from `Retry-After`, when the server sent one. */
  readonly retryAfter?: number;

  constructor(status: number, id?: string, message?: string, retryAfter?: number) {
    super(message || `Recovery request failed with status ${status}`);
    this.name = 'UserRecoveryError';
    this.status = status;
    this.id = id;
    this.retryAfter = retryAfter;
  }
}

type RecoveryRoute = 'reset-link' | 'clear' | 'bypass-code';

const readRetryAfter = (response: Response): number | undefined => {
  const header = response.headers.get('Retry-After');
  if (header === null || header.trim() === '') return undefined;
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
};

const readErrorBody = async (response: Response): Promise<{ id?: string; message?: string }> => {
  try {
    const body: unknown = await response.json();
    const error = (body as { error?: unknown } | null)?.error;
    if (typeof error !== 'object' || error === null) return {};
    const { id, message } = error as { id?: unknown; message?: unknown };
    return {
      id: typeof id === 'string' ? id : undefined,
      message: typeof message === 'string' ? message : undefined,
    };
  } catch {
    return {};
  }
};

/**
 * Creates the recovery client. Every call is a POST to
 * `/admin/users/{id}/2fa/recovery/...` with `getAccessToken()` as a Bearer token.
 *
 * **Admin consoles only.** Use it only in an operator's own admin console,
 * behind the operator's admin sign-in, with an admin token. Never put it in an
 * end-user app: the admin token must never reach an end user's browser.
 */
export const createUserRecoveryClient = (options: UserRecoveryClientOptions): UserRecoveryClient => {
  const origin = options.url.replace(/\/+$/, '');
  const base = '/admin/users';

  const post = async <T>(userId: string, route: RecoveryRoute, body?: Record<string, string>): Promise<T> => {
    const doFetch = options.fetch ?? globalThis.fetch;
    const token = await options.getAccessToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await doFetch(`${origin}${base}/${encodeURIComponent(userId)}/2fa/recovery/${route}`, {
      method: 'POST',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      const { id, message } = await readErrorBody(response);
      throw new UserRecoveryError(response.status, id, message, readRetryAfter(response));
    }
    return (await response.json()) as T;
  };

  return {
    sendResetLink: async (userId, appId) => {
      const answer = await post<UserRecoveryResetLink & { link?: string; token_id?: string }>(userId, 'reset-link', {
        app_id: appId,
      });
      return { expires_at: answer.expires_at, email_sent: answer.email_sent };
    },
    clearSecondFactors: async (userId) => {
      const answer = await post<UserRecoveryCleared>(userId, 'clear');
      return { email_sent: answer.email_sent };
    },
    issueBypassCode: async (userId) => {
      const answer = await post<UserRecoveryBypassCode>(userId, 'bypass-code');
      return { code: answer.code, expires_at: answer.expires_at, email_sent: answer.email_sent };
    },
  };
};
