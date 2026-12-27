import type { Page, Request } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, jwt, tokens } from './email-verification.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { setupPasswordless } from './passwordless-approval.helpers';
import { mockRoute } from './push-runtime.helpers';
import settings from './responses/app-settings-default.json';

export const api = 'http://localhost:5432';
export const appId = 'test_app_id';
export const email = 'mailbox@example.com';
export const setupText = 'This service is not set up correctly. Contact its administrator.';
export const originError = 'error.api.origin.not.allowed';
export const setupIds = [originError, 'error.api.app.cookie.requires.pkce'] as const;
export const setupStatus = (id: string) => (id === originError ? 403 : 400);
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const empty = { token_delivery: 'cookie', cookies: [] };
export const owed = {
  tfa_token: jwt({ type: 'tfa', challenge_id: 'pending', aud: [appId] }),
  challenge_id: 'pending',
  totp_digits: 6,
};

export async function noRetry(page: Page) {
  await expect(page.getByRole('button', { name: /try again/i })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /try again/i })).toHaveCount(0);
  await expect(page.getByText(/^try again[.!]?$/i)).toHaveCount(0);
}

export async function expectSetup(page: Page) {
  await expect(page.getByText(setupText, { exact: true })).toBeVisible();
  await expect(page.getByText('Test diagnostic')).toHaveCount(0);
  await noRetry(page);
}

export function cookieSession(acr = '1') {
  return {
    token_delivery: 'cookie',
    cookies: ['app_access', 'app_refresh'],
    expires_in: 3600,
    refresh_challenge: Buffer.from('a fresh challenge for the browser').toString('base64url'),
    id_token: jwt({
      type: 'id_token',
      aud: [appId],
      email,
      phone_number: '+447700900123',
      acr,
      auth_time: Math.floor(Date.now() / 1000),
    }),
  };
}

export const jsonSession = () => ({
  ...tokens(),
  access_token: jwt({ type: 'access', aud: [appId], scopes: ['openid', 'email'], acr: '1' }),
  id_token: cookieSession('3').id_token,
});

// Cross-origin, same-site: only a credentialed request includes the HttpOnly access cookie.
export async function setCookies(page: Page) {
  await page.context().addCookies([
    { name: 'app_access', value: 'active', domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' },
    { name: 'app_refresh', value: 'renew', domain: 'localhost', path: '/auth', httpOnly: true, sameSite: 'Lax' },
  ]);
}

export async function expectSession(request: Request) {
  const headers = await request.allHeaders();
  expect(new URL(request.url()).origin).toBe(api);
  expect(headers.cookie).toContain('app_access=active');
  if (new URL(request.url()).pathname.startsWith('/auth/')) expect(headers.cookie).toContain('app_refresh=renew');
  expect(headers['x-passflow-csrf']).toBe('1');
  expect(headers).not.toHaveProperty('authorization');
}

type View =
  | 'button'
  | 'child'
  | 'confirm'
  | 'standalone'
  | 'signin'
  | 'override'
  | 'account'
  | 'guest'
  | 'invite'
  | 'cloud'
  | 'step'
  | 'handler'
  | 'manual'
  | 'setup'
  | 'approvals'
  | 'ending'
  | 'start'
  | 'return';

export async function installApp(page: Page, options: { json?: boolean; settings?: object } = {}) {
  await page.context().route(
    (url) => url.origin !== appOrigin,
    (route) => route.abort(),
  );
  await setupPasswordless(page, { pkce: false });
  await mockRoute(page, '/app/settings', 'GET', () => ({
    json: {
      ...settings,
      id: appId,
      active: true,
      force_passwordless_login: false,
      defaults: {},
      token_delivery: options.json ? 'json_body' : 'cookie',
      ...options.settings,
    },
  }));
  await mockRoute(page, '/user/me', 'GET', () => ({ json: { id: 'email-code-test-user', email } }));
  await mockRoute(page, '/auth/login', 'POST', () => ({ json: options.json ? jsonSession() : cookieSession() }));
}

/** Opens a view of src/dev-cookie-app.tsx, on the path of the screen it shows. */
export async function openApp(page: Page, view: View, query: Record<string, string> = {}, target = '/account') {
  const screens: Partial<Record<View, string>> = {
    guest: 'invitation',
    invite: 'invitation',
    setup: 'two-factor-setup',
    manual: 'verify-challenge-otp',
    confirm: 'signout',
    standalone: 'signout',
  };
  const address = new URL(`/cookie-app/${view}/${screens[view] ?? 'signin'}`, appOrigin);
  address.search = new URLSearchParams(query).toString();
  await page.addInitScript(
    (config) => {
      window.cookieApp = config;
    },
    { target, credentials: jsonSession() },
  );
  await page.goto(address.href);
}

export const active = (page: Page) => page.getByText('Active session', { exact: true });

export async function startSession(page: Page) {
  await button(page, 'Start session').click();
  await expect(active(page)).toBeVisible();
}

export async function settled(page: Page) {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await waitForRequestsSoFar(page);
}
