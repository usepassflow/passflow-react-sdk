import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { jwt } from './email-verification.helpers';
import { screen } from './enrollment-contract.helpers';
import { linkToken, statusPath, validated, validationPath } from './enrollment-link-session.helpers';
import { address, app, hold, infoPath, mockHosted, readMessage } from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';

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
