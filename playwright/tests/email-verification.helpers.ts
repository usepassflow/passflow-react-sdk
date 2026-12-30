import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import appSettings from './responses/app-settings-default.json';

/** Where the demo runs. Only the recording of the use cases sets another address. */
export const appOrigin = process.env.USECASE_ORIGIN || 'http://localhost:5173';
/** The server of the demo app. The recording builds the demo with the same value. */
export const apiOrigin = process.env.USECASE_API || 'http://localhost:5432';
export const successUrl = `${appOrigin}/signed-in`;
export const prompt = 'We sent a code to a***@example.com.';
export const password = 'Str0ngPassword!724';

export const jwt = (claims: Record<string, unknown>) => [
  Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ sub: 'email-code-test-user', exp: 4102444800, ...claims })).toString('base64url'),
  'signature',
].join('.');

export const tokens = () => ({
  access_token: jwt({ type: 'access', scopes: ['openid', 'email'] }),
  refresh_token: jwt({ type: 'refresh' }),
  id_token: jwt({ type: 'id_token', email: 'mailbox@example.com' }),
  token_type: 'Bearer',
  expires_in: 3600,
});

export const codeStep = (challengeId = 'challenge-original') => ({
  challenge_id: challengeId,
  email_verification_required: true,
  message: prompt,
});

export const errorBody = (id: string, message: string, status: number, location: string) => ({
  error: { id, message, status, location, time: '2026-11-03T18:00:00Z' },
});

export const setupEmailFlow = async (page: Page) => {
  await page.route('**/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/passflow-settings.json') }));
  await page.route('**/app/settings', (route) => route.fulfill({
    json: { ...appSettings, pkce_enabled: false, defaults: { redirect: successUrl } },
  }));
  await page.route(`${successUrl}**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Authentication complete</h1>' }));
};

export type CredentialFlow = 'signup' | 'signin';
export const endpointFor = (flow: CredentialFlow) => flow === 'signup' ? '/auth/register' : '/auth/login';

export const submitCredentials = async (page: Page, flow: CredentialFlow, search = '') => {
  await page.goto(`${appOrigin}/web/${flow}${search}`);
  await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: flow === 'signup' ? 'Sign Up' : 'Sign In', exact: true }).click();
};

export const codeInput = (page: Page) => page.getByRole('textbox', { name: prompt, exact: true });

export const expectSignedIn = async (page: Page, response: ReturnType<typeof tokens>) => {
  await expect(page).toHaveURL((url) =>
    url.origin === appOrigin && url.pathname === '/signed-in');
  // A use case ends on the demo's page with the SDK's signed-in screen, a spec on the plain page of these helpers.
  const heading = test.info().project.name === 'usecases' ? "You're signed in" : 'Authentication complete';
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  // Existing invitation tests establish "access" as the browser session key. The app stores it before it leaves.
  expect(await page.evaluate(() => localStorage.getItem('access'))).toBe(response.access_token);
  expect(decodeURIComponent(page.url())).toContain(response.access_token);
};

/** Stops the page's clock before navigation, so the resend countdown starts at its full length and only the test moves it. */
export const stopClock = async (page: Page) => {
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1_000);
};

/** Callers stop the clock first. */
export const waitForResend = async (page: Page) => {
  const resend = page.getByRole('button', { name: /^Resend code(?:\s+\(\d+\))?$/ });
  await expect(resend).toBeDisabled();
  await expect(resend).toHaveText(/\(30\)$/);
  // The countdown starts each second's timer when it draws the number before, so a longer run can overtake it.
  const shown = async () => (await resend.textContent()) ?? '';
  for (let label = await shown(); /\(\d+\)/.test(label); label = await shown()) {
    await page.clock.runFor(1_000);
    await expect(resend).not.toHaveText(label);
  }
  await expect(resend).toBeEnabled();
  return resend;
};
