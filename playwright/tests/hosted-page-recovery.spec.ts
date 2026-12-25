import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { codeInput, codeStep, jwt, password } from './email-verification.helpers';
import {
  address, app, checkPath, expectDestination, expectFactor, expectNoDeparture, expectPrompt, expectRefusedAddress,
  expectSignedIn, factor, failure, foreign, mockHosted, own, urlError, verifyFactor,
} from './hosted-page.helpers';
import { expiresAt, MATCH_CODE, OTP, setupPasswordless } from './passwordless-approval.helpers';

const change = '/auth/password/change';
const start = '/auth/passwordless/start';

async function savePassword(page: Page, redirect_url?: string) {
  // A tenant here must not reach the address: a reset is no join.
  const token = jwt({ type: 'password_reset', redirect_url, passflow_tm: { team: { tenant_id: 'team', groups: {} } } });
  await page.goto(address('/password/reset', { token }));
  await page.getByLabel('New password', { exact: true }).fill(password);
  const sent = page.waitForRequest('**' + change);
  await page.getByRole('button', { name: 'Save new password', exact: true }).click();
  expect((await sent).postDataJSON()).toMatchObject({ password });
}

// REQ-reset
for (const source of ['answer', 'token', 'neither', 'token after factor']) {
  test(`reset uses ${source}`, async ({ page }) => {
    const server = await mockHosted(page);
    if (source === 'answer') {
      await page.route('**' + change, (route) => server.complete(route, { redirect_url: foreign }));
    } else if (source === 'token after factor') {
      await page.route('**' + change, (route) => route.fulfill({ json: factor }));
    }
    const tokenAddress = source === 'answer' ? 'https://return.example.test/other' : foreign;
    await savePassword(page, source === 'neither' ? undefined : tokenAddress);

    if (source === 'neither') {
      await expectSignedIn(page);
      await expectNoDeparture(page, server);
      return;
    }
    if (source === 'token after factor') {
      await expectFactor(page);
      await expectNoDeparture(page, server);
      await verifyFactor(page);
    }
    await expectDestination(page, foreign);
    expect(server.requests(checkPath).map((r) => r.postDataJSON())).toMatchObject([{ redirect_url: foreign }]);
  });
}

// REQ-reset
test('a sign-in without an invitation keeps the ordinary text for a refused address', async ({ page }) => {
  const server = await mockHosted(page);
  await page.route('**' + checkPath, (route) =>
    failure(route, 400, 'error.app.redirect.url.not.registered', 'Not registered'),
  );
  await savePassword(page, foreign);
  await expectRefusedAddress(page, false);
  expect(server.visits().filter((url) => url.startsWith('https://return.example.test/'))).toEqual([]);
});

// REQ-exit
test('leaving a reset code forces fresh credentials', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  await page.route('**' + change, (route) => route.fulfill({ json: codeStep('reset-mail') }));
  await savePassword(page, foreign);
  await expect(codeInput(page)).toBeVisible();
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expectPrompt(page);
  await expectNoDeparture(page, server);
});

async function requestLink(page: Page, pkce: boolean) {
  await setupPasswordless(page, { pkce });
  await page.route('**' + start, (route) =>
    route.fulfill({ json: { challenge_id: 'direct-link', expires_at: expiresAt, match_code: MATCH_CODE } }),
  );
  await page.goto(address('/signin', { redirectto: own, ...(pkce ? urlError : {}) }));
  await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
  const started = page.waitForRequest('**' + start);
  await page.getByRole('button', { name: 'Sign In with email link', exact: true }).click();
  expect((await started).postDataJSON()).not.toHaveProperty('redirect_url');
}

// REQ-direct-link
test('a direct email link forgets the starting target in a new tab', async ({ page, context }) => {
  const starter = await mockHosted(page);
  await page.route('**/auth/passwordless/status', (route) => route.fulfill({ json: { status: 'pending' } }));
  await requestLink(page, false);
  await expect(page.getByRole('button', { name: /Resend email/ })).toBeVisible();
  const tab = await context.newPage();
  const server = await mockHosted(tab);
  await tab.route('**/auth/passwordless/complete', (route) => server.complete(route));
  const completion = tab.waitForRequest('**/auth/passwordless/complete');
  await tab.goto(address('/verify-challenge-otp', { app_id: app, challenge_id: 'direct-link', otp: OTP }));
  expect((await completion).postDataJSON()).toMatchObject({ challenge_id: 'direct-link', otp: OTP });
  await expectSignedIn(tab);
  await expectNoDeparture(tab, server);
  await expectNoDeparture(page, starter);
});

// REQ-exit
test('leaving email-link waiting forces fresh credentials', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person', pkce: true });
  await page.route('**/auth/passwordless/status', (route) => route.fulfill({ json: { status: 'denied' } }));
  await requestLink(page, true);
  await expect(page.getByText('This sign-in was denied. Start again.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start again', exact: true }).click();
  await expectPrompt(page);
  await expectNoDeparture(page, server);
});
