import type { Page, Route } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, setupEmailFlow, successUrl } from './email-verification.helpers';
import { corsHeaders } from './enrollment-contract.helpers';
import appSettings from './responses/app-settings-default.json';
import { stubKeyBrowser } from './security-keys.helpers';

export const email = 'ann@example.com';
export const loginRequest = '?state=from-the-app';
const session = 'recovery-session';

type Reply = { status?: number; json: unknown };
type Answer = Reply | 'lost' | Promise<Reply>;
type Sent = { path: string; body: Record<string, unknown>; bearer?: string };

export const refused = (id: string, status: number): Reply => ({
  status,
  json: { error: { id, message: 'Raw server text', status, location: '', time: '' } },
});

export const started = { json: { recovery_id: 'recovery-1', expires_in: 600, code_length: 8 } };
export const setUp = (...set_up: string[]) => ({
  json: { next: 'set_up', expires_in: 600, set_up, recovery_session: session },
});
export const owes = (...second_factors: { method: string; sent_to?: string }[]) => ({
  json: { next: 'second_factor', expires_in: 600, second_factors, recovery_session: session },
});
export const recovered = (fields: Record<string, unknown> = {}) => ({
  json: { status: 'recovered', set_up: 'passkey', removed: ['passkey'], ...fields },
});
export const passkeyStart = {
  json: {
    challenge_id: 'passkey-1',
    publicKey: {
      challenge: 'AQID',
      rp: { id: new URL(appOrigin).hostname, name: 'App' },
      user: { id: 'AQ', name: email, displayName: email },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    },
  },
};

/** Answers the recovery calls, each path with its answers in turn. A call without an answer fails the test. */
export async function openRecovery(
  page: Page,
  answers: Record<string, Answer[]> = {},
  { methods = ['email_code', 'recovery_code', 'admin_request'], closesPrompt = false, search = loginRequest } = {},
) {
  const sent: Sent[] = [];
  await setupEmailFlow(page);
  await stubKeyBrowser(page, 'signup', closesPrompt);
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: {
        ...appSettings,
        pkce_enabled: false,
        force_passwordless_login: false,
        defaults: { redirect: successUrl },
        recovery: { methods },
        auth_strategies: [
          { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
          { type: 'passkey', strategy: {} },
        ],
      },
    }),
  );
  await page.route('**/auth/recovery/**', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: corsHeaders });
    const path = new URL(request.url()).pathname.replace('/auth/recovery/', '');
    sent.push({ path, body: request.postDataJSON(), bearer: request.headers().authorization });
    const answer = await answers[path]?.shift();
    if (answer === 'lost') return route.abort('connectionfailed');
    return route.fulfill({ headers: corsHeaders, ...(answer ?? refused('error.test.no_answer', 400)) } as Parameters<
      Route['fulfill']
    >[0]);
  });
  await page.goto(`${appOrigin}/web/recovery${search}`);
  return { sent, paths: () => sent.map(({ path }) => path) };
}

export const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
/** A button whose name also holds its description. */
export const choose = (page: Page, name: string) => page.getByRole('button', { name }).click();
export const expectTitle = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1 })).toHaveText(name);

export async function nameAccount(page: Page) {
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await press(page, 'Continue');
  await expectTitle(page, 'How can you prove it is you?');
}

/** The first proof with a recovery code. */
export async function proveWithCode(page: Page) {
  await nameAccount(page);
  await choose(page, 'Use a recovery code');
  await page.getByRole('textbox', { name: 'Recovery code' }).fill('abcd-efgh');
  await press(page, 'Continue');
}

/** The login page with the request of the app, and nobody logged in. */
export async function expectLoginPage(page: Page) {
  await expect(page).toHaveURL((url) => url.pathname === '/web/signin' && url.searchParams.get('state') === 'from-the-app');
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toMatch(/recovery-session|"access"|"refresh"|id_token/);
}
