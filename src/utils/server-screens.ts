import type { AppSettings } from '@passflow/core';
import type { ScreenFlow } from '@/components/provider/resolve-screens';
import { readParentChallengeIdFromURL } from './url-params';
import { isValidUrl } from './validate-url';

/** Where an app's sign-in screens are, as the server publishes it under `screens` in the app's settings. */
export type ServerScreens = {
  /** A flow without a path is on the hosted page. When this is false, that flow has no page. */
  hosted_login: boolean;
  /** The address of the app that the paths below follow. */
  base_url?: string;
  sign_in?: string;
  sign_up?: string;
  forgot_password?: string;
  reset_password?: string;
  invitation?: string;
  recovery?: string;
  /** Has no hosted page: without a path it is not served. */
  push_approval?: string;
};

const PATHS = {
  signIn: 'sign_in',
  signUp: 'sign_up',
  forgotPassword: 'forgot_password',
  resetPassword: 'reset_password',
  invitation: 'invitation',
  accountRecovery: 'recovery',
  pushApproval: 'push_approval',
} as const satisfies Record<ScreenFlow, keyof ServerScreens>;

/** Undefined for an older server, which does not send it. */
export const serverScreensOf = (settings: unknown): ServerScreens | undefined => {
  const screens = (settings as { screens?: ServerScreens | null } | null | undefined)?.screens;
  return typeof screens === 'object' && screens !== null ? screens : undefined;
};

/** The test of core's `authRedirect`, which refuses such an app. A field an older server does not send refuses nothing. */
export const refusesHostedSignIn = (settings: AppSettings | undefined, isBff: boolean): boolean =>
  (settings?.token_delivery === 'cookie' && !isBff) || settings?.public_client === false;

/** The address of a flow in the app: a full one, or only its path when the server names no `base_url`. */
export const serverAddressOf = (server: ServerScreens, flow: ScreenFlow): string | undefined => {
  const path = server[PATHS[flow]];
  return path && `${(server.base_url ?? '').replace(/\/+$/, '')}${path}`;
};

/**
 * Whether a passkey made on the hosted page may not work on the app's own login form: that form is on a host the
 * passkey's relying party id does not cover, or on one this page cannot know. `server` is undefined off the hosted page.
 */
export const isPasskeyForHostedFormOnly = (server: ServerScreens | undefined, relyingPartyId: string): boolean => {
  const form = server && serverAddressOf(server, 'signIn');
  if (!form) return false;
  try {
    const { hostname } = new URL(form);
    const domain = relyingPartyId.toLowerCase();
    return hostname !== domain && !hostname.endsWith(`.${domain}`);
  } catch {
    return true;
  }
};

/**
 * What a move between the app and the hosted page takes along: the open sign-in request and nothing else of the query.
 * With `asksForForm` the page shows its form also to a live session.
 */
export const openRequest = (appId?: string, asksForForm = false): Record<string, string> => {
  const request = readParentChallengeIdFromURL();
  return { appid: appId ?? '', ...(request && { parent_challenge_id: request }), ...(asksForForm && { prompt: 'login' }) };
};

/**
 * Where a link of the hosted login page leads: the app's own screen with the open request, `own` when the hosted page
 * shows that flow, or null when it has no page.
 */
export const hostedLink = (
  server: ServerScreens | undefined,
  flow: 'signIn' | 'signUp' | 'forgotPassword' | 'accountRecovery',
  own: string | null,
  appId?: string,
): string | null => {
  if (!server) return own;
  const address = serverAddressOf(server, flow);
  if (!address) return server.hosted_login === false ? null : own;
  if (!isValidUrl(address)) return own;
  const query = new URLSearchParams(openRequest(appId)).toString();
  // The form knows the method only when the link is used: `linkAddress` adds it.
  const method = flow === 'forgotPassword' ? '&default_method=' : '';
  // In front of a hash route: the app reads the request from the query of its page.
  const [page = '', ...hash] = address.split(/(?=#)/);
  return `${page}${page.includes('?') ? '&' : '?'}${query}${method}${hash.join('')}`;
};

/**
 * The address a link opens. One from `hostedLink` has its whole query already, except the method and `prompt=login`, with
 * which the page shows its form also to a live session.
 */
export const linkAddress = (to: string, search = ''): string => {
  if (isValidUrl(to) && to.includes('?')) {
    const query = new URLSearchParams(search);
    const method = encodeURIComponent(query.get('default_method') ?? '');
    const prompt = query.get('prompt') === 'login' ? '&prompt=login' : '';
    const [page = '', ...hash] = to.replace(/default_method=(?=#|$)/, () => `default_method=${method}`).split(/(?=#)/);
    return `${page}${prompt}${hash.join('')}`;
  }
  return search ? `${to}${search.startsWith('?') ? search : `?${search}`}` : to;
};
