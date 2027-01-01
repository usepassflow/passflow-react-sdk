import { isValidJWTFormat, type Passflow, parseToken } from '@passflow/core';
import type { NavigateFunction } from '@/context';
import { undefinedOnCatch } from './undefined-on-catch';
import { isEmailedLink, readParentChallengeIdFromURL } from './url-params';

const without = (search: string, names: string[]): string => {
  const params = new URLSearchParams(search);
  for (const name of names) params.delete(name);
  return params.toString();
};

/**
 * The search without what a failed redirect put there. On another screen it would show the old error again. `connection`
 * goes too: once the error is gone, it would start SSO by itself.
 */
export const withoutRedirectErrors = (search: string): string =>
  without(search, ['code', 'error', 'error_description', 'error_uri', 'message', 'connection', 'connection_id']);

/**
 * The search for a new sign-in or its 2FA step: the original one, without anything that belonged to this attempt. A
 * reset token must not reach the verify URL, and the attempt's own destination is not carried across 2FA.
 */
export const signInSearch = (search: string): string =>
  without(withoutRedirectErrors(search), ['challenge_id', 'expires_at', 'match_code', 'otp', 'flow', 'token', 'redirect_url']);

/**
 * `signInSearch` without the identifier, the reason and the method of the attempt. An identifier left there would stand
 * in for the one typed next. The next attempt writes its own method and `create_tenant`.
 */
export const freshSignInSearch = (search: string): string =>
  without(signInSearch(search), ['reason', 'email', 'phone', 'username', 'type', 'challenge_type', 'create_tenant']);

/**
 * Sends a sign-in that still owes its second factor to the 2FA screen.
 *
 * Every sign-in path can end this way: the server answers with a 2FA token in
 * place of tokens, `@passflow/core` keeps it and saves no session, and
 * `isTwoFactorVerificationRequired()` reads true. The caller must then stop:
 * no success redirect, and no `getUrlWithTokens` — there are no tokens yet.
 *
 * @param search the current search; what `signInSearch` keeps goes onto the 2FA URL
 * @returns true when it navigated, so the caller returns without redirecting
 */
export const routeToSecondFactor = (
  passflow: Pick<Passflow, 'isTwoFactorVerificationRequired'>,
  navigate: NavigateFunction,
  twoFactorVerifyPath: string,
  search = '',
): boolean => {
  if (!passflow.isTwoFactorVerificationRequired()) return false;
  const kept = new URLSearchParams(signInSearch(search));
  // The link is gone from the address then: after a reload a live session of another person must not finish its request.
  if (isEmailedLink(search) && readParentChallengeIdFromURL()) kept.set('prompt', 'login');
  navigate({ to: twoFactorVerifyPath, search: kept.toString() || undefined });
  return true;
};

/**
 * Whether the current URL is a landing that owes its second factor: a
 * federated sign-in on a non-PKCE app comes back with `#tfa_token=` in the
 * fragment and no tokens. Read it before `@passflow/core` is constructed,
 * because core adopts the token and strips the fragment as it starts.
 */
export const urlCarriesTwoFactorToken = (): boolean => {
  if (typeof window === 'undefined' || !window.location.hash) return false;
  return Boolean(new URLSearchParams(window.location.hash.substring(1)).get('tfa_token'));
};

/**
 * Whether the current URL is a return with tokens in the query or the fragment. Read it before `@passflow/core` is
 * constructed, because core adopts them and strips them as it starts.
 */
export const urlCarriesAccessToken = (): boolean =>
  typeof window !== 'undefined' &&
  Boolean(
    new URLSearchParams(window.location.search).get('access_token') ||
      new URLSearchParams(window.location.hash.substring(1)).get('access_token'),
  );

/**
 * Whether the current URL is a return with an authorization code (`?code=`), such as a federated or hosted sign-in
 * landing. Read it before `@passflow/core` is constructed, because core takes the code and strips it.
 */
export const urlCarriesCode = (): boolean =>
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('code');

/** What core stores in this tab when it starts a social or a hosted sign-in. */
const federatedSlotKey = 'passflow_federated_pkce';
const hostedSlotKey = 'passflow_oidc_pkce';

const isStored = (key: string): boolean => undefinedOnCatch((name: string) => sessionStorage.getItem(name))(key) != null;

/** Whether this tab started a hosted sign-in whose return never arrived. Read it before core takes a return. */
export const hasStoredHostedStart = (): boolean => isStored(hostedSlotKey);

/**
 * Whether the current URL is the return of a sign-in this tab started. A `?code=` or `?error=` with nothing stored is
 * the app's own. It follows the rule by which core takes a return, so read it before core does.
 */
export const urlCarriesOwnReturn = (): boolean => {
  if (typeof window === 'undefined') return false;
  const query = new URLSearchParams(window.location.search);
  if (query.get('user_state')) return query.has('code') && isStored(federatedSlotKey);
  return query.has('state') && (query.has('code') || query.has('error')) && isStored(hostedSlotKey);
};

/**
 * Whether the current URL is a landing whose account has no proved email address: the server mailed a code and names
 * its challenge in the fragment. Read it before core takes the landing, because core strips the fragment.
 */
export const urlCarriesEmailChallenge = (): boolean => {
  if (typeof window === 'undefined') return false;
  const fragment = new URLSearchParams(window.location.hash.substring(1));
  return Boolean(fragment.get('challenge_id')) && fragment.get('email_verification_required') === 'true';
};

/**
 * The app a `#tfa_token=` landing belongs to: the one the token names in `challenge_app_id`, or in `aud` from an older
 * server. An address in `aud` is no app. A federated return carries no `appid`, and the server takes the token only
 * under that app, so discovery (which answers with the default login app) would be wrong. Read for routing only: the
 * server checks the signature and refuses any other pairing.
 *
 * Only on a page served by the API's own origin, the hosted login, which already takes its app from the URL. Any other
 * page keeps its app whatever a link says.
 */
export const twoFactorTokenAppId = (apiUrl: string | undefined): string | undefined => {
  if (!apiUrl || !urlCarriesTwoFactorToken()) return undefined;
  const api = undefinedOnCatch((url: string) => new URL(url, window.location.href))(apiUrl);
  if (api?.origin !== window.location.origin) return undefined;
  const token = new URLSearchParams(window.location.hash.substring(1)).get('tfa_token') ?? '';
  if (!isValidJWTFormat(token)) return undefined;
  const claims: { aud?: unknown; challenge_app_id?: unknown } | undefined = undefinedOnCatch(parseToken)(token);
  if (typeof claims?.challenge_app_id === 'string' && claims.challenge_app_id) return claims.challenge_app_id;
  const appId = Array.isArray(claims?.aud) ? claims.aud[0] : claims?.aud;
  return typeof appId === 'string' && appId && !appId.includes('://') ? appId : undefined;
};
