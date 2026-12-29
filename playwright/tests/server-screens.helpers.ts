import type { Page, Route } from '@playwright/test';
import { expect } from '../fixture';
import { corsHeaders } from './enrollment-contract.helpers';
import { signedJwt } from './hosted-landing.helpers';
import { mount } from './hosted-page.helpers';
import { api, appOrigin, gateAppId, tokens } from './sign-in-gate.helpers';

/** Every flow in the app, as the server publishes it. */
export const allInApp = {
  hosted_login: true,
  base_url: appOrigin,
  sign_in: '/signin',
  sign_up: '/signup',
  forgot_password: '/forgot-password',
  reset_password: '/password/reset',
  invitation: '/invitation',
};

/** The query the server opens a page with for its request number `count`. */
export const requestQuery = (count = 1) => ({ appid: gateAppId, parent_challenge_id: `request-${count}` });

/**
 * A redirect of the server. Playwright does not route a redirected request, so a page stands in for it. It replaces
 * itself, so Back does not lead to it.
 */
const sendTo = (route: Route, address: string) =>
  route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(address)})</script>` });

type Options = {
  /** Where the server has the sign-in and the sign-up. */
  signIn?: string;
  signUp?: string;
  /** The server has a session already. */
  hasSession?: boolean;
};

/**
 * The server's side of a sign-in: /oidc/authorize answers with a code when the server has a session, unless it is told to
 * ask again, else it opens a request and sends the browser to the form. A password or a new account that names this request ends it. Call it after
 * `mockGateServer`, which answers a sign-in without a request.
 */
export async function mockSignInRequests(page: Page, options: Options = {}) {
  const { signIn = `${appOrigin}/signin`, signUp = `${appOrigin}/signup` } = options;
  const server = {
    hasSession: options.hasSession ?? false,
    /** What /oidc/authorize was asked for. */
    starts: [] as URL[],
    /** The bodies of the passwords and new accounts sent. */
    signIns: [] as Record<string, unknown>[],
    /** The addresses the browser left for to end the server's session. */
    signOuts: [] as URL[],
    /** Where the end of the last request sends the browser: back to the app with a code. */
    answer: () => {
      const start = server.starts.at(-1)?.searchParams;
      return `${start?.get('redirect_uri')}?${new URLSearchParams({ code: 'server-code', state: start?.get('state') ?? '' })}`;
    },
  };
  await page.route(`${api}/oidc/authorize**`, (route) => {
    const start = new URL(route.request().url());
    server.starts.push(start);
    const { prompt, max_age } = Object.fromEntries(start.searchParams);
    if (server.hasSession && prompt !== 'login' && max_age !== '0') return sendTo(route, server.answer());
    const form = prompt === 'create' ? signUp : signIn;
    return sendTo(route, `${form}?${new URLSearchParams(requestQuery(server.starts.length))}`);
  });
  const finished = new Set<string>();
  await page.route('**/oidc/requests/**', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
    const start = server.starts.at(-1)?.searchParams;
    const callback = { redirect_uri: start?.get('redirect_uri'), state: start?.get('state') };
    if (!finished.has(id)) return route.fulfill({ headers: corsHeaders, json: { request_id: id, ...callback } });
    const error = { id: 'error.auth.flow.parent.completed', error: 'invalid_request', error_description: 'Completed' };
    return route.fulfill({ status: 400, headers: corsHeaders, json: { ...error, ...callback } });
  });
  await page.route('**/auth/session/exchange', (route) => route.fulfill({ status: 401, headers: corsHeaders, json: {} }));
  await page.route(
    (url) => url.pathname === '/auth/login' || url.pathname === '/auth/register',
    (route) => {
      const body = route.request().postDataJSON();
      server.signIns.push(body);
      if (body.parent_challenge_id !== requestQuery(server.starts.length).parent_challenge_id) return route.fallback();
      server.hasSession = true;
      finished.add(body.parent_challenge_id);
      return route.fulfill({ json: { redirect_url: server.answer() } });
    },
  );
  await page.route(`${api}/oidc/token`, (route) =>
    route.fulfill({
      json: {
        ...tokens(),
        id_token: signedJwt({
          type: 'id_token',
          aud: [gateAppId],
          email: 'mailbox@example.com',
          nonce: server.starts.at(-1)?.searchParams.get('nonce'),
        }),
      },
    }),
  );
  await page.route(`${api}/oidc/end_session**`, (route) => {
    const signOut = new URL(route.request().url());
    server.signOuts.push(signOut);
    server.hasSession = false;
    return sendTo(route, signOut.searchParams.get('post_logout_redirect_uri') ?? appOrigin);
  });
  return server;
}

/**
 * The server's own pages, /web and below it: the demo of the hosted login (src/dev-cookie-login.tsx). Call it after
 * `mockHosted`. Returns the addresses that were opened.
 */
export async function serveHostedLogin(page: Page): Promise<URL[]> {
  const visits: URL[] = [];
  await page.route(
    (url) => url.origin === api && /^\/web(\/|$)/.test(url.pathname),
    (route) => {
      const url = new URL(route.request().url());
      visits.push(url);
      return sendTo(route, `${appOrigin}${mount}${url.pathname.slice('/web'.length) || '/signin'}${url.search}`);
    },
  );
  return visits;
}

/** The page is at `path` with the open request, `more`, and nothing else in the query. */
export async function expectWithRequest(page: Page, path: string, more: Record<string, string> = {}, count = 1) {
  await expect(page).toHaveURL((url) => url.pathname === path && url.searchParams.has('parent_challenge_id'));
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ ...requestQuery(count), ...more });
}
