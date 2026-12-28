import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { keyBlocked, keyFixture, requestId, tenantId } from '../../src/test/bank-lock-fixtures';
import { dialog, keysPath, keysRegion, stepUpReply, submitTotp } from './bank-lock.helpers';
import { appOrigin, jwt } from './email-verification.helpers';
import { screen } from './enrollment-contract.helpers';
import { linkToken, statusPath, validated, validationPath } from './enrollment-link-session.helpers';
import { address, app, expectPrompt, hold, infoPath, mockHosted, readMessage } from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { mockRoute } from './push-runtime.helpers';
import { stubRegisteredMethods } from './upgrade-held-factors.helpers';

const email = 'mailbox@example.com';
const challenge = { type: 'passwordless', app_id: app, challenge_id: 'mailed', email };
const routes = [
  {
    path: '/signup',
    content: (page: Page) => page.getByRole('heading', { name: 'Create your account' }),
  },
  {
    path: '/forgot-password',
    query: { default_method: 'email_or_username' },
    content: (page: Page) => page.getByRole('button', { name: 'Send reset instructions' }),
  },
  {
    path: '/forgot-password/success',
    query: { email },
    content: (page: Page) => page.getByText('Check your email', { exact: true }),
  },
  {
    path: '/password/reset',
    query: { token: jwt({ type: 'password_reset' }) },
    content: (page: Page) => page.getByRole('button', { name: 'Save new password' }),
  },
  {
    path: '/verify-challenge-otp',
    query: { ...challenge, challenge_type: 'otp' },
    content: (page: Page) => page.getByRole('textbox', { name: 'Verification code' }),
  },
  {
    path: '/verify-challenge-magic-link',
    query: { ...challenge, challenge_type: 'magic_link' },
    content: (page: Page) => page.getByRole('button', { name: /Resend email/ }),
  },
  {
    path: '/two-factor-setup-magic-link/' + linkToken,
    query: { appid: 'link-app' },
    content: (page: Page) => screen(page, 'setup-start'),
  },
  {
    path: '/push-approval',
    content: (page: Page) => page.getByTestId('push-approval-invalid'),
  },
  {
    path: '/signout',
    query: { client_id: app },
    content: (page: Page) => page.getByTestId('sign-out-screen'),
  },
] as const;

// REQ-independent
for (const route of routes) {
  test(`${route.path} remains usable when the account read fails`, async ({ page }) => {
    const server = await mockHosted(page, { account: 500 });
    await page.route('**' + validationPath, (route) => route.fulfill(validated));
    await page.route('**' + statusPath, (route) => route.fulfill({ json: { enabled: false } }));
    await page.route('**/auth/passwordless/status', (route) => route.fulfill({ json: { status: 'pending' } }));
    await page.route((url) => url.pathname === '/oidc/end_session/info', (route) => route.fulfill({
      json: { csrf_token: 'csrf-test', app_name: 'Workspace', account: email, app_id: app },
    }));
    const release = await hold(page, infoPath);
    const content = route.content(page);
    await page.goto(address(route.path, 'query' in route ? route.query : {}));
    await expect(content).toBeVisible();
    await expect(page.getByTestId('session-loading')).toHaveCount(0);
    await waitForRequestsSoFar(page);
    release();

    // Some pages need no account at all. If they did request it, check both sides of the response.
    for (const request of server.requests(infoPath)) {
      const response = await request.response();
      expect(response?.status()).toBe(500);
      await response?.finished();
    }
    await waitForRequestsSoFar(page);
    await expect(content).toBeVisible();
    await expect(page.getByText(readMessage(500), { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('session-error')).toHaveCount(0);
  });
}

// REQ-step-up
test('a changed account during Add a key hides the old keys and stops the request', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  const start = keysPath + '/add/start';
  await mockRoute(page, keysPath, 'GET', () => ({ json: { keys: [keyFixture()] } }));
  await mockRoute(page, start, 'POST', () => stepUpReply(403, keyBlocked));
  await stubRegisteredMethods(page);
  await mockRoute(page, '/auth/session/upgrade', 'POST', () => {
    server.state.account = 'different-person';
    return { status: 204 };
  });

  await page.goto(address('/bank-lock/keys'));
  const list = keysRegion(page).getByRole('list', { name: 'Bank-lock keys' });
  const add = page.getByRole('button', { name: 'Add a key', exact: true });
  await expect(list).toContainText('Desk key');
  await expect(add).toBeEnabled();
  // Exclude the initial list reads, including any StrictMode duplicate.
  await waitForRequestsSoFar(page);
  const beforeAdd = server.traffic.length;
  await add.click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  const refreshed = page.waitForResponse('**' + infoPath);
  await submitTotp(page);
  expect(await (await refreshed).json()).toMatchObject({ sub: 'different-person' });

  await expect(dialog(page)).toBeHidden();
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).toHaveText('Your sign-in changed or could not be checked. Reopen this page.');
  await expect(list).toBeHidden();
  await expect(page.getByText('Desk key', { exact: true })).toBeHidden();
  await expect(add).toBeHidden();
  await waitForRequestsSoFar(page);
  const keyRequests = server.traffic.slice(beforeAdd)
    .filter((request) => new URL(request.url()).pathname.startsWith(keysPath))
    .map((request) => request.method() + ' ' + new URL(request.url()).pathname);
  expect(keyRequests).toEqual(['POST ' + start]);
});

// REQ-retry, REQ-prompt
test('a bank-lock 403 offers a fresh sign-in with the app and full return address', async ({ page }) => {
  await mockHosted(page, { account: 403 });
  const original = address('/bank-lock', { tenant_id: tenantId, request_id: requestId });
  await page.goto(original);
  const error = page.getByTestId('session-error');
  await expect(error).toBeVisible();
  await expect(error).toContainText(readMessage(403));
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeEnabled();
  const again = page.getByRole('button', { name: 'Sign in again', exact: true });
  await expect(again).toBeEnabled();
  await expect(page).toHaveURL(original);

  await again.click();
  await expectPrompt(page);
  const url = new URL(page.url());
  expect(url.origin).toBe(appOrigin);
  expect(url.searchParams.getAll('appid')).toEqual([app]);
  expect(url.searchParams.getAll('redirectto')).toEqual([original]);
});

test('Go back from an unreadable invitation asks for a new sign-in, whoever is signed in', async ({ page }) => {
  await mockHosted(page, { account: 'older-person' });
  await page.goto(address('/invitation', { invite_token: 'broken' }));
  await page.getByRole('button', { name: 'Go back' }).click();
  await expectPrompt(page);
  await waitForRequestsSoFar(page);
  await expectPrompt(page);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ appid: app, prompt: 'login' });
});
