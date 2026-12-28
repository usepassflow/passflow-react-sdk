import { type AuthRedirectOptions, type Passflow, type PlatformAdapter, WebAdapter } from '@passflow/core';
import { setupErrorMessageFrom } from './auth-error';
import { fullRedirectUrl } from './redirect-url';
import { unescapeAmpersands } from './url-params';

const returnPathKey = 'passflow_return_to';

/** Tells the developer why the app cannot start a hosted sign-in. An address in the message loses its query and fragment. */
const logSetupError = (error: unknown): void => {
  if (setupErrorMessageFrom(error) === null) return;
  const { id, code, message } = error as { id?: string; code?: string; message?: string };
  console.error(`[passflow] ${id ?? code}: ${message?.replace(/(\w+:\/\/[^\s?#]*)[?#]\S*/g, '$1')}`);
};

/** The page that leaves now only sends on, so the browser's Back must not stop at it. */
let isPassedThrough = false;

/** Core's browser platform, which can also leave a page without keeping it in the history. */
export const createWebPlatform = (): PlatformAdapter => {
  const platform = new WebAdapter();
  const navigateTo = platform.navigateTo.bind(platform);
  platform.navigateTo = (url) => (isPassedThrough ? window.location.replace(url) : navigateTo(url));
  return platform;
};

/** Goes to the hosted sign-in. The remembered page stays as it is. */
export const goToHostedSignIn = (passflow: Passflow, options?: AuthRedirectOptions, passesThrough = false): Promise<void> => {
  isPassedThrough = passesThrough;
  return passflow
    .authRedirect(options)
    .catch((error: unknown) => {
      logSetupError(error);
      throw error;
    })
    .finally(() => {
      isPassedThrough = false;
    });
};

/** The hosted pages that are opened by their address, not by a sign-in request. */
const HOSTED_PAGES = {
  forgotPassword: { path: '/web/forgot-password' },
  resetPassword: { path: '/web/password/reset', token: 'token' },
  invitation: { path: '/web/invitation', token: 'invite_token' },
} as const;

/**
 * Leaves for a hosted page in place of this one, so the browser's Back returns to the page before. Only the page's own
 * token or method goes along, never the rest of the query.
 */
export const openHostedPage = (passflow: Passflow, page: keyof typeof HOSTED_PAGES, redirectUrl: string): void => {
  const url = new URL(`${passflow.url.replace(/\/+$/, '')}${HOSTED_PAGES[page].path}`);
  const appId = passflow.appId ?? '';
  if (page === 'forgotPassword') {
    // The sign-in form names the method in the address. Older hosted pages show an error without it.
    const method = new URLSearchParams(window.location.search).get('default_method');
    url.search = new URLSearchParams({
      appid: appId,
      redirectto: redirectUrl,
      ...(method && { default_method: method }),
    }).toString();
  } else {
    const { token } = HOSTED_PAGES[page];
    const value = new URLSearchParams(unescapeAmpersands(window.location.search)).get(token) ?? '';
    url.search = new URLSearchParams({ [token]: value, appId }).toString();
  }
  window.location.replace(url.href);
};

/** Remembers a page of this app, by default this one with its query and fragment, to open after a sign-in in this tab. */
export const rememberReturnPath = (page = window.location.pathname + window.location.search + window.location.hash): void => {
  try {
    sessionStorage.setItem(returnPathKey, page);
  } catch {}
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
