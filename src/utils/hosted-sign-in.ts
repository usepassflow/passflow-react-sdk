import {
  type AuthRedirectOptions,
  COMPANY_LOGIN_REQUIRED_ERROR_ID,
  type LogOutOptions,
  type LogOutResult,
  type Passflow,
  type PlatformAdapter,
  WebAdapter,
} from '@passflow/core';
import { setupErrorMessageFrom } from './auth-error';
import { getUrlErrors } from './get-url-errors';
import { pageWithoutRecoveryLink, readRecoveryLink, recoveryFragment } from './recovery-link';
import { fullRedirectUrl } from './redirect-url';
import { openRequest } from './server-screens';
import { unescapeAmpersands } from './url-params';

const returnPathKey = 'passflow_return_to';
const signedOutKey = (appId = '') => `passflow_signed_out_${appId}`;

/** After a sign-out the next sign-in in this tab asks for the credentials again. */
export const rememberSignOut = (appId?: string): void => {
  try {
    sessionStorage.setItem(signedOutKey(appId), '1');
  } catch {}
};

export const forgetSignOut = (appId?: string): void => {
  try {
    sessionStorage.removeItem(signedOutKey(appId));
  } catch {}
};

/** Nobody signed in since a sign-out in this tab. */
export const hasSignedOutHere = (appId?: string): boolean => {
  try {
    return sessionStorage.getItem(signedOutKey(appId)) !== null;
  } catch {
    return false;
  }
};

/** Tells the developer why the app cannot start a hosted sign-in. An address in the message loses its query and fragment. */
const logSetupError = (error: unknown): void => {
  if (setupErrorMessageFrom(error) === null) return;
  const { id, code, message } = error as { id?: string; code?: string; message?: string };
  console.error(`[passflow] ${id ?? code}: ${message?.replace(/(\w+:\/\/[^\s?#]*)[?#]\S*/g, '$1')}`);
};

/** The page that leaves now only sends on, so the browser's Back must not stop at it. */
let isPassedThrough = false;

/** Core has sent the browser to another page. */
let hasLeft = false;

/**
 * Signs the user out. When core then leaves the page, this waits until the browser shows the page again, at most 10
 * seconds: the user may stay in the browser's "Leave site?" dialog.
 * `onEnded` runs in both cases as soon as core is done.
 */
export const signOut = async (passflow: Passflow, options?: LogOutOptions, onEnded?: () => void): Promise<LogOutResult> => {
  hasLeft = false;
  const result = await passflow.logOut(options).finally(onEnded);
  if (hasLeft) {
    await new Promise((resolve) => {
      window.addEventListener('pageshow', resolve, { once: true });
      setTimeout(resolve, 10_000);
    });
  }
  return result;
};

/** Core's browser platform, which can also leave a page without keeping it in the history. */
export const createWebPlatform = (): PlatformAdapter => {
  const platform = new WebAdapter();
  const navigateTo = platform.navigateTo.bind(platform);
  platform.navigateTo = (url) => {
    hasLeft = true;
    if (isPassedThrough) window.location.replace(url);
    else navigateTo(url);
  };
  return platform;
};

/** Goes to the hosted sign-in. The remembered page stays as it is. */
export const goToHostedSignIn = (passflow: Passflow, options?: AuthRedirectOptions, passesThrough = false): Promise<void> => {
  isPassedThrough = passesThrough;
  const asksAgain = options?.maxAge === undefined && hasSignedOutHere(passflow.appId);
  return passflow
    .authRedirect(asksAgain ? { ...options, maxAge: 0 } : options)
    .catch((error: unknown) => {
      logSetupError(error);
      throw error;
    })
    .finally(() => {
      isPassedThrough = false;
    });
};

/** The hosted pages that are opened by their address. The sign-in and the sign-up only for a request that is open already. */
const HOSTED_PAGES = {
  signIn: { path: '/web' },
  signUp: { path: '/web/signup' },
  forgotPassword: { path: '/web/forgot-password' },
  accountRecovery: { path: '/web/recovery' },
  resetPassword: { path: '/web/password/reset', token: 'token' },
  invitation: { path: '/web/invitation', token: 'invite_token' },
} as const;

/** Without it the hosted page would finish the open request with the session of whoever is signed in there. */
const companyRefusal = (): Record<string, string> => {
  const { error, connectionId } = getUrlErrors();
  if (error !== COMPANY_LOGIN_REQUIRED_ERROR_ID) return {};
  return { error, ...(connectionId && { connection_id: connectionId }) };
};

/**
 * Leaves for a hosted page in place of this one, so the browser's Back returns to the page before. Only the open request,
 * the refusal of an address that needs its company login, `prompt=login` for the sign-in and the page's own token or method
 * go along, never the rest of the query.
 */
export const openHostedPage = (passflow: Passflow, page: keyof typeof HOSTED_PAGES, redirectUrl: string): void => {
  const url = new URL(`${passflow.url.replace(/\/+$/, '')}${HOSTED_PAGES[page].path}`);
  if (page === 'signIn' || page === 'signUp') {
    // The way out of an account recovery or a password reset put it in the address.
    const asksForForm = page === 'signIn' && new URLSearchParams(window.location.search).get('prompt') === 'login';
    url.search = new URLSearchParams({ ...openRequest(passflow.appId, asksForForm), ...companyRefusal() }).toString();
  } else if (page === 'forgotPassword') {
    // The sign-in form names the method in the address. Older hosted pages show an error without it.
    const method = new URLSearchParams(window.location.search).get('default_method');
    url.search = new URLSearchParams({
      ...openRequest(passflow.appId),
      redirectto: redirectUrl,
      ...(method && { default_method: method }),
    }).toString();
  } else if (page === 'accountRecovery') {
    url.search = new URLSearchParams(openRequest(passflow.appId)).toString();
    // The token stays in the fragment, which reaches no server.
    url.hash = recoveryFragment(readRecoveryLink(window.location.search, window.location.hash));
  } else {
    const { token } = HOSTED_PAGES[page];
    const value = new URLSearchParams(unescapeAmpersands(window.location.search)).get(token) ?? '';
    url.search = new URLSearchParams({ [token]: value, appId: passflow.appId ?? '' }).toString();
  }
  window.location.replace(url.href);
};

/**
 * Remembers a page of this app, by default this one with its query and fragment, to open after a sign-in in this tab.
 * An administrator's recovery link is a secret, so it is left out.
 */
export const rememberReturnPath = (page = window.location.pathname + window.location.search + window.location.hash): void => {
  try {
    sessionStorage.setItem(returnPathKey, pageWithoutRecoveryLink(page));
  } catch {}
};

const ISSUER_TIMEOUT_MS = 5000;

/** The name the server gives itself. Null when it cannot be read in time. */
export const readIssuer = async (serverUrl: string): Promise<string | null> => {
  try {
    const url = new URL(`${serverUrl.replace(/\/+$/, '')}/.well-known/openid-configuration`, window.location.href);
    const answer = await Promise.race([
      fetch(url.href, { credentials: 'omit' }).then((response) => (response.ok ? response.json() : null)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), ISSUER_TIMEOUT_MS)),
    ]);
    return typeof answer?.issuer === 'string' ? answer.issuer : null;
  } catch {
    return null;
  }
};

/**
 * The SSO connection the server opened a page of the app with. The server names itself beside it in `iss`: any other
 * `connection` is a value of the app's own. `issuer` is what `readIssuer` gave, undefined when it was not asked.
 */
export const serverConnection = (query: URLSearchParams, issuer: string | null | undefined): string | null =>
  issuer && query.get('iss') === issuer ? query.get('connection') : null;

/** The page without that `connection` and its `iss`. Works on the raw query, so every other value keeps its exact encoding. */
export const withoutConnection = (page: string, issuer: string | null | undefined): string => {
  const [, path, query = '', hash = ''] = /^([^?#]*)\??([^#]*)(.*)$/s.exec(page) ?? [];
  if (!serverConnection(new URLSearchParams(query), issuer)) return page;
  const kept = query.split('&').filter((pair) => {
    const params = new URLSearchParams(pair);
    return !params.has('connection') && !params.has('iss');
  });
  return `${path}${kept.length > 0 ? `?${kept.join('&')}` : ''}${hash}`;
};

export const forgetReturnPath = (): void => {
  try {
    sessionStorage.removeItem(returnPathKey);
  } catch {}
};

/**
 * Starts the hosted sign-in. With no `redirectUrl`, the hosted login sends the
 * browser back to the origin root, `${origin}/`, and the page the user started
 * on waits in sessionStorage until `takeReturnPath()` reads it. The root works
 * because the provider takes the sign-in return on whatever page it mounts on,
 * and an app served from the origin root is loaded at `/` with or without an SPA
 * fallback. An app served under a sub-path is not at `/`: it passes its own
 * `redirectUrl`, such as `${origin}/app/`.
 *
 * A `redirectUrl` the caller gives is used, a path as its full address, and any page an earlier,
 * abandoned sign-in stored is forgotten, so that landing goes nowhere else. It
 * must be on the origin of the page that starts the sign-in: a landing on another
 * origin gives neither `SignIn` nor `Error`.
 *
 * Rejects when the sign-in cannot start. When the app is not set up for it, the reason is also in the console.
 */
export const startHostedSignIn = (passflow: Passflow, options?: AuthRedirectOptions): Promise<void> => {
  // The hosted login page itself has no hosted sign-in to go to: core rejects, and no page is stored.
  if (passflow.hostedSession) return goToHostedSignIn(passflow, options);
  if (options?.redirectUrl) {
    forgetReturnPath();
    return goToHostedSignIn(passflow, { ...options, redirectUrl: fullRedirectUrl(options.redirectUrl) });
  }
  rememberReturnPath();
  return goToHostedSignIn(passflow, { ...options, redirectUrl: `${window.location.origin}/` });
};

/**
 * The stored value as a path on this origin, with dot segments resolved, or
 * undefined. The check runs on the resolved path: `/..//evil.example` resolves
 * to `//evil.example`, which a browser reads as another host. A `\` anywhere is
 * refused, since browsers read it as `/`. The percent-decoded path is checked
 * the same way, with tabs and newlines removed as a URL parser removes them, so
 * a router that decodes `to` cannot turn `/%09/evil.example` into another host.
 */
const rootRelativePath = (value: string): string | undefined => {
  if (!value.startsWith('/') || value.includes('\\')) return undefined;
  let url: URL;
  let decoded: string;
  try {
    url = new URL(value, window.location.origin);
    decoded = decodeURIComponent(url.pathname).replace(/[\t\n\r]/g, '');
  } catch {
    return undefined;
  }
  if (url.origin !== window.location.origin) return undefined;
  if (url.pathname.startsWith('//') || decoded.startsWith('//') || decoded.includes('\\')) return undefined;
  return url.pathname + url.search + url.hash;
};

/**
 * Reads and forgets the page stored by `rememberReturnPath()`. Undefined when
 * none is stored; `/` when the stored value is not a path on this origin.
 */
export const takeReturnPath = (): string | undefined => {
  let value: string | null;
  try {
    value = sessionStorage.getItem(returnPathKey);
    sessionStorage.removeItem(returnPathKey);
  } catch {
    return undefined;
  }
  if (value === null) return undefined;
  return rootRelativePath(value) ?? '/';
};
