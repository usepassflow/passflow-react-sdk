import type { Page, Request, Route } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin } from './email-verification.helpers';
import { address, app, exchangePath, factor, failure, type HostedServer, mailed, mockHosted, mount, urlError } from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';

export const okta = { id: 'conn-okta', name: 'Okta', provider: 'oidc' };
export const auth0 = { id: 'conn-auth0', name: 'Auth0', provider: 'auth0' };
/** What the server answers for the login page of the company Acme, which signs in with Okta. */
export const acme = { company: 'Acme', connection: okta };

export const loginPagePath = '/auth/sso/login-page';
export const startPath = '/auth/sso/start';

export const companyLoginPath = '/auth/sso/company-login';
/** The connection of the company that owns the domain of a typed address. An app's settings never list it. */
export const companyConnection = 'conn-acme';
export const companyRequired = 'error.company.login_required';
export const companyRequiredText = 'To use this email address, log in through your company.';
export const companyOfferText = 'You can log in through your company.';
export const companyCodeOfferText = `${companyOfferText} To get a code or a link instead, press that button again.`;
export const companyLoginButton = (page: Page) =>
  page.getByRole('button', { name: 'Log in through your company', exact: true });

/** The login page of Acme, without its query and without a trailing slash. */
export const companyPage = `${appOrigin}${mount}/sso/${okta.id}`;
export const companyAddress = (query: Record<string, string> = {}) => address(`/sso/${okta.id}`, query);
/** The `redirect_url` of a start on that page: the page itself, never /open. */
export const companyLanding = `${companyPage}?appid=${app}&redirectto=${encodeURIComponent(companyPage)}`;
/** Where a finished sign-in goes, and only a finished one. A route of the server. */
export const openUrl = `${companyPage}/open?appid=${app}`;

const server = 'http://localhost:5432';
const otherOrigin = 'https://auth.example.test';
type IssuerAnswer = string | 500 | 'no answer' | 'late';
/**
 * The server sends `connection` and its own `iss` to the start address of an app. On an ordinary page of the app the two
 * count only when `iss` is exactly the issuer the server publishes.
 */
export const fromServer: { name: string; iss: string; issuer: IssuerAnswer }[] = [
  { name: 'the issuer of the server', iss: server, issuer: server },
  { name: 'an issuer of another origin than the configured server', iss: otherOrigin, issuer: otherOrigin },
];
/** With any other the `connection` is the app's own. */
export const notFromServer: { name: string; iss?: string; issuer: IssuerAnswer; reads: number }[] = [
  { name: 'no iss', issuer: server, reads: 0 },
  { name: 'the iss of another server', iss: 'https://login.example.test', issuer: server, reads: 1 },
  { name: 'the address of the server when its issuer is another', iss: server, issuer: otherOrigin, reads: 1 },
  { name: 'one slash more than the issuer', iss: `${server}/`, issuer: server, reads: 1 },
  { name: 'an iss that is not an address', iss: 'not an address', issuer: server, reads: 1 },
  { name: 'an issuer that the server fails to give', iss: server, issuer: 500, reads: 1 },
  { name: 'an issuer that cannot be read', iss: server, issuer: 'no answer', reads: 1 },
  { name: 'an issuer that comes after more than 5 seconds', iss: server, issuer: 'late', reads: 1 },
];
/**
 * The discovery document of the server, open to every page as the real one is: a request with cookies would be refused.
 * Returns the requests for it, and `release`, which sends a late answer.
 */
export async function mockIssuer(page: Page, issuer: IssuerAnswer) {
  const reads: Request[] = [];
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`${server}/.well-known/openid-configuration`, async (route) => {
    reads.push(route.request());
    if (issuer === 'no answer') return route.abort();
    if (issuer === 'late') await held;
    return route.fulfill({
      status: issuer === 500 ? 500 : 200,
      headers: { 'access-control-allow-origin': '*' },
      json: issuer === 500 ? {} : { issuer: issuer === 'late' ? server : issuer },
    });
  });
  return { reads, release };
}

/** One plain read per page load, as a server without credentials for this page allows it. */
export function expectPlainReads(reads: Request[], count: number) {
  expect(reads.map((request) => request.method())).toEqual(Array(count).fill('GET'));
  for (const request of reads) {
    const names = Object.keys(request.headers());
    expect(names.filter((name) => /^(x-|cookie$|authorization$|content-type$)/i.test(name))).toEqual([]);
  }
}
/** The page with `connection` in its address, and `iss` when there is one. */
export const linkTo = (page: string, iss?: string) => {
  const [path = '', hash = ''] = page.split('#');
  const query = new URLSearchParams({ connection: okta.id, ...(iss === undefined ? {} : { iss }) });
  return `${path}${path.includes('?') ? '&' : '?'}${query}${hash && `#${hash}`}`;
};

/** The fields without which a sign-in form of the demo is not a login of its own. */
export const typedLogin = '#email_or_username, #password, input[type="password"], input[type="email"]';

/** The button of a connection that stands alone: on a company's page, and on a form with no other method. */
export const connectionButton = (page: Page, name = okta.name) =>
  page.getByRole('button', { name: `Continue with ${name}`, exact: true });
/** The button of a connection under "Or continue with", beside the app's other methods. */
export const connectionBeside = (page: Page, name = okta.name) => page.getByRole('button', { name, exact: true });

/** Whether the company of an email has a login of its own. Returns the bodies of the asks. */
export async function mockCompanyLogin(page: Page, answer = 'none') {
  const asks: unknown[] = [];
  await page.route(
    (url) => url.pathname === companyLoginPath,
    (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      asks.push(route.request().postDataJSON());
      return route.fulfill({
        json: { company_login: answer, ...(answer === 'none' ? {} : { connection_id: companyConnection }) },
      });
    },
  );
  return asks;
}

/**
 * The start of an SSO sign-in. It answers with an address on the server, which sends the browser on: to the address
 * `back` gives for the start's `redirect_url`, or, when it gives none, to the identity provider, which stays open.
 * No email has a company login: call `mockCompanyLogin` after it for one that has.
 */
export async function mockSsoStart(page: Page, back?: (redirectUrl: string) => string | undefined) {
  await mockCompanyLogin(page);
  const starts: { body: Record<string, unknown>; headers: Record<string, string> }[] = [];
  await page.route(
    (url) => url.pathname === startPath,
    (route) => {
      const request = route.request();
      if (request.method() !== 'POST') return route.fallback();
      starts.push({ body: request.postDataJSON(), headers: request.headers() });
      const next = new URL('/auth/sso/continue', request.url());
      next.searchParams.set('continue', `handle-${starts.length}`);
      return route.fulfill({ json: { auth_url: next.href } });
    },
  );
  await page.route(
    (url) => url.pathname === '/auth/sso/continue',
    (route) => {
      const address = back?.(String(starts.at(-1)?.body.redirect_url));
      return route.fulfill({
        contentType: 'text/html',
        body: address
          ? `<script>location.replace(${JSON.stringify(address)})</script>`
          : '<h1>Identity provider</h1>',
      });
    },
  );
  return starts;
}

export const identityProvider = (page: Page) => page.getByRole('heading', { name: 'Identity provider', exact: true });

/** How a sign-in comes back to the page that started it. */
export type SsoReturn = 'code' | 'second factor' | 'emailed code' | 'finished' | 'error' | 'stays';

type CompanyOptions = {
  account?: string | null;
  pkce?: boolean;
  back?: SsoReturn;
  /** The answer for the login page. Default: Acme with Okta. */
  read?: (route: Route) => Promise<void>;
};

/**
 * The hosted login with the login page of Acme. The app has a password, Google and a connection of the whole service
 * too, so a page that shows one of them is seen. `account` is who an older session belongs to.
 */
export async function mockCompany(page: Page, options: CompanyOptions = {}) {
  const pkce = options.pkce ?? options.back === 'code';
  const server = await mockHosted(page, { account: options.account ?? null, pkce, providers: true });
  server.state.authTime = 1000;
  const state = { back: options.back ?? 'finished' };
  await page.route(
    (url) => url.pathname === loginPagePath,
    (route) => (options.read ? options.read(route) : route.fulfill({ json: acme })),
  );
  await page.route(
    (url) => /\/sso\/[^/]+\/open$/.test(url.pathname),
    (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Start address of the app</h1>' }),
  );
  if (state.back === 'second factor' && pkce) {
    await page.route('**' + exchangePath, (route) => route.fulfill({ json: factor }));
  }
  const starts = await mockSsoStart(page, (redirectUrl) => {
    if (state.back === 'stays') return undefined;
    // The server adds its values to the address it was given.
    const back = new URL(redirectUrl);
    if (state.back === 'finished') {
      server.state.account = 'new-person';
      server.state.authTime = 2000;
    } else if (state.back === 'error') {
      for (const [name, value] of Object.entries(urlError)) back.searchParams.set(name, value);
    } else {
      back.searchParams.set('user_state', 'state');
      if (state.back === 'code' || pkce) back.searchParams.set('code', 'returned-code');
      else back.hash = state.back === 'emailed code' ? mailed : `#tfa_token=${factor.tfa_token}`;
    }
    return back.href;
  });
  return { server, starts, state };
}

/** The server refuses to exchange the code of a return. */
export const refuseExchange = (page: Page) =>
  page.route('**' + exchangePath, (route) => failure(route, 400, 'error.api.code.invalid', 'Operator detail'));

const openVisits = (server: HostedServer) => server.visits().filter((url) => new URL(url).pathname.endsWith('/open'));

/** The page left for the server's /open, once, with the app id and nothing else in the address. */
export async function expectOpened(page: Page, server: HostedServer) {
  await expect(page.getByRole('heading', { name: 'Start address of the app' })).toBeVisible();
  expect(page.url()).toBe(openUrl);
  expect(openVisits(server)).toEqual([openUrl]);
}

export async function expectNotOpened(page: Page, server: HostedServer) {
  await waitForRequestsSoFar(page);
  expect(openVisits(server)).toEqual([]);
}

/** The company's page is ready: one button, and no other way to sign in. */
export async function expectCompanyPage(page: Page) {
  await expect(connectionButton(page)).toBeEnabled({ timeout: 20_000 });
  expect(new URL(page.url()).origin + new URL(page.url()).pathname.replace(/\/$/, '')).toBe(companyPage);
  await expect(page.getByRole('button')).toHaveCount(1);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.locator(typedLogin)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /sign up|forgot/i })).toHaveCount(0);
  await expect(page.getByTestId('signed-in')).toHaveCount(0);
}

/** The company's page after a sign-in was left: a reload does not let an older session end it. */
export async function expectCompanyPrompt(page: Page) {
  await expect(page).toHaveURL((url) => url.origin + url.pathname === companyPage && url.searchParams.get('prompt') === 'login', {
    timeout: 20_000,
  });
  await expectCompanyPage(page);
  expect(new URL(page.url()).searchParams.get('appid')).toBe(app);
}

/** Records the requests of the page to `path`. */
export const requestsTo = (page: Page, path: string) => {
  const sent: Request[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'OPTIONS' && new URL(request.url()).pathname === path) sent.push(request);
  });
  return sent;
};
