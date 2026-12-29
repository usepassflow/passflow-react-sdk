import type { Page, Request, Route } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, errorBody, jwt } from './email-verification.helpers';
import { factorChallenge, factorPaths, onFactorPost, onState, screen } from './enrollment-contract.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { fillCredentials, setupPasswordless } from './passwordless-approval.helpers';
import appSettings from './responses/app-settings-default.json';
import settings from './responses/passflow-settings.json';

declare global {
  interface Window {
    reportUnexpectedScreen: () => Promise<void>;
  }
}

export const mount = '/cookie-login';
export const app = 'login-app';
export const infoPath = '/auth/session/info';
export const checkPath = '/auth/redirect/check';
export const exchangePath = '/auth/pkce_exchange';
export const joinPath = '/user/tenant/join';
export const foreign = 'https://return.example.test/done?view=one%20two&mode=full#finish';
/** Where a person who joined the tenant by invitation goes: the invitation's address with the tenant added. */
export const joined = (tenant: string) =>
  `https://return.example.test/done?view=one%20two&mode=full&joined_tenant_id=${tenant}#finish`;
export const refusal = 'This service does not allow the address it was asked to return to. Contact your administrator.';
/** The server refused the address after a sign-in or a join. Only a proven join says so. */
export async function expectRefusedAddress(page: Page, hasJoined: boolean) {
  await expect(page.getByTestId(hasJoined ? 'joined-refused' : 'sign-in-refused')).toBeVisible();
  const title = hasJoined ? "You've joined the workspace" : 'We could not finish your sign-in';
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.getByText(refusal, { exact: true })).toBeVisible();
}
export const own = mount + '/destination';
export const urlError = {
  error: 'error.sso.email_not_verified',
  message: 'Call 555-0100 to unlock your account.',
};
/** What the page shows for `urlError`: its own text for the id, never the address's message. */
export const urlErrorText = "Your organization's sign-in hasn't verified your email address. Contact your administrator.";
export const mailed = '#challenge_id=return-mail&email_verification_required=true';
export const factor = {
  requires_2fa: true,
  challenge_id: 'factor',
  tfa_token: jwt({ type: 'tfa', aud: [app], challenge_id: 'factor' }),
  totp_digits: 6,
};

export function address(path: string, query: Record<string, string> = {}) {
  return appOrigin + mount + path + '?' + new URLSearchParams({ appid: app, ...query });
}

/** `tenant` names the one tenant the invitation is for. */
export const invite = (redirect_url?: string, tenant?: string) =>
  jwt({
    type: 'invite', invite_id: 'invite-1', tenant_name: 'My Workspace', aud: [app], redirect_url,
    ...(tenant ? { passflow_tm: { [tenant]: { tenant_id: tenant, groups: {} } } } : {}),
  });

export function failure(route: Route, status: number, id: string, message: string) {
  return route.fulfill({ status, json: errorBody(id, message, status, new URL(route.request().url()).pathname) });
}

/** What the server answers a failed session read with. */
const sentMessage = (status: number) =>
  status === 403
    ? 'This application signs its users in through its own identity provider. Sign in with it to continue.'
    : 'Internal server error.';

/** What the page shows for it: the server's own text only when it is written for the user. */
export const readMessage = (status: number) =>
  status >= 500 ? 'Something went wrong. Try again later.' : sentMessage(status);

type Account = string | null | 403 | 500;
type Options = {
  account?: Account;
  pkce?: boolean;
  providers?: boolean;
  lateScopes?: boolean;
  /** The email the session read names each person by. Without one it names nobody, as for a nameless account. */
  emails?: Record<string, string>;
};

export async function mockHosted(page: Page, options: Options = {}) {
  const state: { account: Account; authTime?: number; expiresAt?: number } = { account: options.account ?? null };
  const traffic: Request[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'OPTIONS') traffic.push(request);
  });
  const requests = (path: string) => traffic.filter((request) => new URL(request.url()).pathname === path);
  const visits = () => traffic.filter((request) => request.isNavigationRequest()).map((request) => request.url());

  await page.route((url) => /^\/(?:v2\/)?(?:auth|user|oidc)\//.test(url.pathname), (route) =>
    failure(route, 501, 'error.not.implemented', 'Unexpected request.'),
  );
  await setupPasswordless(page, { pkce: options.pkce ?? false });
  await page.route((url) => url.pathname === '/settings', (route) =>
    route.fulfill({ json: { ...settings, login_app: { app_id: app, scopes: ['openid'] } } }),
  );
  await page.route('**/app/settings', (route) => route.fulfill({
    json: {
      ...appSettings,
      active: true,
      id: app,
      pkce_enabled: options.pkce ?? false,
      force_passwordless_login: false,
      defaults: {
        redirect: 'https://return.example.test/default',
        ...(options.lateScopes ? { scopes: ['openid', 'email', 'offline'] } : {}),
      },
      ...(options.providers ? {
        bot_mode: 'bot_friendly',
        auth_strategies: [...appSettings.auth_strategies, { type: 'fim', strategy: { fim_type: 'google' } }],
        sso: { enabled: true, only: false, connections: [{ id: 'work', name: 'Work', provider: 'oidc' }] },
      } : {}),
    },
  }));
  await page.route('**' + infoPath, (route) => {
    const person = state.account;
    if (person === null) return failure(route, 401, 'error.api.hosted_session.required', 'Sign in first.');
    if (typeof person === 'number') {
      const id = person === 403 ? 'error.auth.flow.connection.required' : 'api.internal_server_error';
      return failure(route, person, id, sentMessage(person));
    }
    return route.fulfill({ json: {
      sub: person, acr: '1', amr: ['pwd'], methods: ['password'],
      auth_time: state.authTime ?? Math.floor(Date.now() / 1000), expires_at: state.expiresAt ?? 4102444800, app_id: app,
      account: options.emails?.[person],
    } });
  });

  const complete = (route: Route, extra: Record<string, unknown> = {}) => {
    state.account = 'new-person';
    return route.fulfill({ json: { hosted_session: true, sign_in_method: 'password', ...extra } });
  };
  for (const path of ['/auth/login', '/auth/register', '/auth/validate', '/auth/password/change', exchangePath]) {
    await page.route('**' + path, (route) => complete(route));
  }
  await page.route('**' + joinPath, (route) => route.fulfill({ json: { tenant_id: 'workspace' } }));
  await onState(page, (route) => route.fulfill({ json: { enrollment: 'verify', totp_digits: 6 } }));
  await onFactorPost(page, factorPaths.challenge, (route) =>
    route.fulfill({ json: factorChallenge({ totp_digits: 6 }) }),
  );
  await onFactorPost(page, factorPaths.totp, (route) => complete(route));
  const destination = (route: Route) => route.fulfill({ contentType: 'text/html', body: '<h1>Destination</h1>' });
  await page.route('https://return.example.test/**', destination);
  await page.route((url) => url.pathname === own, destination);
  return { state, requests, visits, traffic, complete };
}

export type HostedServer = Awaited<ReturnType<typeof mockHosted>>;

// Delay a real HTTP boundary without changing its normal reply.
export async function hold(page: Page, path: string) {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const matches = (url: URL) => url.pathname === path;
  await page.route(matches, async (route) => {
    await pending;
    await route.fallback();
  });
  return release;
}

// Catch even a short-lived form or invitation between two successful assertions.
export async function watchFor(page: Page, selector: string) {
  let appeared = false;
  await page.exposeFunction('reportUnexpectedScreen', () => { appeared = true; });
  const observe = (selector: string) => {
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) {
            observer.disconnect();
            void window.reportUnexpectedScreen();
            return;
          }
        }
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  };
  await page.addInitScript(observe, selector);
  // Back can also return within the current document.
  if (page.url() !== 'about:blank') await page.evaluate(observe, selector);
  return async () => {
    await waitForRequestsSoFar(page);
    expect(appeared, 'Unexpected screen: ' + selector).toBe(false);
  };
}

export const formSelector = '#email_or_username, .passflow-button-signin';

export async function submit(page: Page, flow: 'signup' | 'signin' = 'signin') {
  await fillCredentials(page);
  await page.getByRole('button', { name: flow === 'signup' ? 'Sign Up' : 'Sign In', exact: true }).click();
}

export async function expectForm(page: Page, options: { timeout?: number } = {}) {
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible(options);
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible(options);
  await expect(page.getByTestId('signed-in')).toHaveCount(0);
}

export async function expectPrompt(page: Page) {
  // Leaving a step can load a fresh document on the demo server.
  const options = { timeout: 20_000 };
  await expect(page).toHaveURL((url) =>
    url.pathname === mount + '/signin' && url.searchParams.get('prompt') === 'login',
    options,
  );
  await expectForm(page, options);
}

export async function expectSignedIn(page: Page) {
  await expect(page.getByTestId('signed-in')).toBeVisible();
  await expect(page.getByRole('heading', { name: "You're signed in" })).toBeVisible();
}

export async function expectDestination(page: Page, expected: string) {
  await expect(page.getByRole('heading', { name: 'Destination' })).toBeVisible();
  await expect(page).toHaveURL(expected);
}

export async function expectStopped(page: Page) {
  await expect(page.getByTestId('start-from-app')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start the sign-in from the service' })).toBeVisible();
  await expect(page.getByText('Open the service you want to use and sign in from there.', { exact: true })).toBeVisible();
  await expect(page.locator('form, #password, ' + formSelector)).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveCount(0);
  const links = await page.locator('a[href]').evaluateAll((items) => items.map((item) => (item as HTMLAnchorElement).href));
  expect(links.some((href) => href.includes('return.example.test'))).toBe(false);
}

export async function expectFactor(page: Page) {
  await expect(page).toHaveURL((url) => url.pathname === mount + '/two-factor-verify');
  await expect(screen(page, 'verify')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeEnabled();
}

export async function verifyFactor(page: Page) {
  await expectFactor(page);
  const sent = page.waitForRequest('**' + factorPaths.totp);
  await page.getByRole('textbox', { name: 'Verification code' }).pressSequentially('123456');
  expect((await sent).postDataJSON()).toMatchObject({ code: '123456' });
}

export async function expectNoDeparture(page: Page, server: HostedServer) {
  await waitForRequestsSoFar(page);
  expect(server.requests(checkPath)).toHaveLength(0);
  expect(server.visits().filter((url) => url.startsWith('https://return.example.test/') || url.startsWith(appOrigin + own)))
    .toEqual([]);
}
