import { type Passflow, TokenDeliveryMode, TokenType } from '@passflow/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { serverMessageFor, setupErrorMessageFrom, signOutFailedMessage, signOutInfoFailedMessage } from '@/utils/auth-error';
import { isSafeTarget } from '@/utils/safe-target';

/**
 * The hosted sign-out confirmation, as a hook.
 *
 * The page asks the server what it is signing out of (`GET /oidc/end_session/info`), which also hands back a
 * one-time `csrf_token` and sets its matching cookie. Confirming posts that token back as a form field
 * (`POST /oidc/end_session`); the server compares the two, ends the session and answers where to send the browser.
 * Both calls are same-origin: the server answers them only from the hosted login's own origin.
 *
 * `client_id`, `post_logout_redirect_uri` and `state` come from this page's query string and are passed through
 * untouched, so the server, not the page, decides whether the redirect is allowed. `app_id` there
 * names the Passflow app whose sign-in page Cancel opens when there is no page to go back to. `client_id` can name an
 * OAuth app, which has no login page.
 *
 * Given `passflow`, a sign-out that succeeds also ends the refresh token that client holds (`POST /user/logout`) and
 * deletes its stored tokens before the browser leaves. A failed revoke still deletes them and still redirects.
 * When the revoke answers a `saml_logout_url` (a session from a SAML connection with SP-initiated logout), the browser
 * goes there instead of `redirect_url`, so the identity provider ends its session too. The revoke carries the page's
 * `post_logout_redirect_uri`, where the server sends the browser once the identity provider has answered.
 *
 * In a cookie app only the server can end the client's session, so `passflow.logOut()` runs first. When it is refused,
 * neither session has ended and the user can try again.
 */

/** What GET /oidc/end_session/info answers. */
export type SignOutInfo = {
  csrf_token: string;
  /** Only when `client_id` names a Passflow app. */
  app_name?: string;
  /** The email, username or phone of the signed-in user, when there is one. */
  account?: string;
  /** The Passflow app whose look the screen takes: empty when there is none, undefined when the answer has no such field. */
  app_id?: string;
};

export type SignOutStatus =
  /** Reading the info. */
  | 'loading'
  /** The info could not be read; `retry` reads it again. */
  | 'info-failed'
  /** Awaiting the user's decision. `error` holds the last failed sign-out, if any. */
  | 'ready'
  /** The sign-out is in flight (with a token refresh before it, after a failed one). */
  | 'signing-out'
  /** Signed out; the browser is on its way to `redirect_url`. */
  | 'redirecting';

export type UseSignOutProps = {
  status: SignOutStatus;
  info: SignOutInfo | null;
  error: string | null;
  /** Read the info again, after `info-failed`. */
  retry: () => void;
  confirm: () => Promise<void>;
  cancel: () => void;
};

export type UseSignOutOptions = {
  /** The page's own client, whose stored session ends with the sign-out. Ignored with `hostedSession`: it stores none. */
  passflow?: Passflow;
};

type SignOutParams = { appId: string; clientId: string; postLogoutRedirectUri: string; state: string };

const readParams = (): SignOutParams => {
  const query = new URLSearchParams(window.location.search);
  return {
    appId: query.get('app_id') ?? '',
    clientId: query.get('client_id') ?? '',
    postLogoutRedirectUri: query.get('post_logout_redirect_uri') ?? '',
    state: query.get('state') ?? '',
  };
};

/** `path`, with `name=value` appended only when there is a value. */
const withQuery = (path: string, name: string, value: string): string =>
  value ? `${path}?${new URLSearchParams({ [name]: value })}` : path;

const nonEmpty = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

/** Throws on a network failure, a non-2xx answer, unreadable JSON or a missing token. */
const readInfo = async (clientId: string): Promise<SignOutInfo> => {
  const res = await fetch(withQuery('/oidc/end_session/info', 'client_id', clientId), {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`info ${res.status}`);
  const data = (await res.json()) as Partial<Record<keyof SignOutInfo, unknown>> | null;
  const token = nonEmpty(data?.csrf_token);
  if (!data || !token) throw new Error('info without csrf_token');
  const appId = typeof data.app_id === 'string' ? data.app_id : '';
  return {
    csrf_token: token,
    app_name: nonEmpty(data.app_name),
    account: nonEmpty(data.account),
    app_id: 'app_id' in data ? appId : undefined,
  };
};

/** How long the revoke may hold the redirect. */
const REVOKE_TIMEOUT_MS = 3000;

/**
 * Ends the refresh token `passflow` holds, then deletes its stored tokens. Never throws. `postLogoutRedirectUri`, when
 * there is one, is where the server sends the browser after the identity provider's sign-out.
 *
 * @returns the identity provider's sign-out address the revoke answered, when it answered a safe one
 */
const endStoredSession = async (passflow: Passflow, postLogoutRedirectUri: string): Promise<string | undefined> => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REVOKE_TIMEOUT_MS);
  try {
    const refreshToken = passflow.getToken(TokenType.refresh_token);
    if (!refreshToken && !passflow.getToken(TokenType.access_token)) return undefined;
    const logoutUrl = new URL('/user/logout', passflow.url);
    const send = passflow.withAuth(fetch, { origins: [logoutUrl.origin] });
    const res = await send(logoutUrl.href, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(passflow.appId ? { 'X-Passflow-Clientid': passflow.appId } : {}),
      },
      body: JSON.stringify({
        ...(refreshToken ? { refresh_token: refreshToken } : {}),
        ...(postLogoutRedirectUri ? { post_logout_redirect_uri: postLogoutRedirectUri } : {}),
      }),
      signal: abort.signal,
    });
    if (!res.ok) return undefined;
    const data = (await res.json().catch(() => null)) as { saml_logout_url?: unknown } | null;
    const samlLogoutUrl = data?.saml_logout_url;
    return typeof samlLogoutUrl === 'string' && isSafeTarget(samlLogoutUrl) ? samlLogoutUrl : undefined;
  } catch {
    // The tokens are deleted below whether or not the server ended them.
    return undefined;
  } finally {
    clearTimeout(timer);
    passflow.reset();
  }
};

export const useSignOut = ({ passflow }: UseSignOutOptions = {}): UseSignOutProps => {
  const params = useMemo(readParams, []);

  const [status, setStatus] = useState<SignOutStatus>('loading');
  const [info, setInfo] = useState<SignOutInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // A failed sign-out may have spent or outlived its token, so the next one reads a fresh token first.
  const tokenStale = useRef(false);
  // Set once a cookie app's own session has ended: a next confirm then only has the hosted one left to end.
  const endedCookieSession = useRef<{ samlLogoutUrl?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    readInfo(params.clientId).then(
      (data) => {
        if (cancelled) return;
        setInfo(data);
        setStatus('ready');
      },
      () => {
        if (cancelled) return;
        setError(signOutInfoFailedMessage);
        setStatus('info-failed');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [params.clientId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const confirm = useCallback(async (): Promise<void> => {
    if (!info) return;
    setStatus('signing-out');
    setError(null);
    if (passflow && !endedCookieSession.current && passflow.getDeliveryMode() === TokenDeliveryMode.Cookie) {
      try {
        const { samlLogoutUrl } = await passflow.logOut({
          postLogoutRedirectUri: params.postLogoutRedirectUri || undefined,
        });
        endedCookieSession.current = samlLogoutUrl && isSafeTarget(samlLogoutUrl) ? { samlLogoutUrl } : {};
      } catch (e) {
        setError(setupErrorMessageFrom(e) ?? signOutFailedMessage);
        setStatus('ready');
        return;
      }
    }
    try {
      let token = info.csrf_token;
      if (tokenStale.current) {
        const fresh = await readInfo(params.clientId);
        setInfo(fresh);
        token = fresh.csrf_token;
        tokenStale.current = false;
      }

      const body = new URLSearchParams({ confirm: '1', csrf_token: token });
      if (params.clientId) body.set('client_id', params.clientId);
      if (params.postLogoutRedirectUri) body.set('post_logout_redirect_uri', params.postLogoutRedirectUri);
      if (params.state) body.set('state', params.state);

      const res = await fetch('/oidc/end_session', {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      const data = (await res.json().catch(() => null)) as { redirect_url?: unknown } | null;
      const redirectUrl = data?.redirect_url;
      if (res.ok && typeof redirectUrl === 'string' && isSafeTarget(redirectUrl)) {
        setStatus('redirecting');
        let samlLogoutUrl = endedCookieSession.current?.samlLogoutUrl;
        if (passflow && !passflow.hostedSession && !endedCookieSession.current) {
          samlLogoutUrl = await endStoredSession(passflow, params.postLogoutRedirectUri);
        }
        window.location.href = samlLogoutUrl ?? redirectUrl;
        return;
      }
      tokenStale.current = true;
      setError(serverMessageFor(data) ?? signOutFailedMessage);
      setStatus('ready');
    } catch {
      tokenStale.current = true;
      setError(signOutFailedMessage);
      setStatus('ready');
    }
  }, [info, params, passflow]);

  const cancel = useCallback((): void => {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    window.location.href = withQuery('/web/signin', 'app_id', params.appId);
  }, [params.appId]);

  return { status, info, error, retry, confirm, cancel };
};
