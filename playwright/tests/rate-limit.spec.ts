import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, errorBody, jwt, password } from './email-verification.helpers';

// The server refuses a request over its limit before it reads it. The screen says so in the server's words, and the user
// can send the same form again later.
const text = 'Забагато запитів. Спробуйте пізніше.';
const strategy = (challenge: string) => ({
  type: 'internal',
  strategy: { identity: 'email', challenge, transport: challenge === 'password' ? 'none' : 'email' },
});

const refuse = async (page: Page, path: string, challenge = 'password', id = 'error.api.rate_limited') => {
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: { type: 'web', active: true, pkce_enabled: true, auth_strategies: [strategy(challenge)], defaults: {} },
    }),
  );
  await page.route(`**${path}`, (route) => route.fulfill({ status: 429, json: errorBody(id, text, 429, path) }));
};

const email = (page: Page) => page.getByLabel('Email', { exact: true });

for (const [screen, path, button] of [
  ['signin', '/auth/login', 'Sign In'],
  ['signup', '/auth/register', 'Sign Up'],
] as const) {
  test(`${screen} with a password`, async ({ page }) => {
    await refuse(page, path);
    await page.goto(`${appOrigin}/web/${screen}`);
    await email(page).fill('mailbox@example.com');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: button, exact: true }).click();

    await expect(page.getByRole('alert')).toHaveText(text);
    await expect(page.getByRole('button', { name: button, exact: true })).toBeEnabled();
  });
}

for (const [challenge, button] of [
  ['otp', 'Sign In with email code'],
  ['magic_link', 'Sign In with email link'],
]) {
  for (const id of ['error.api.rate_limited', 'error.passwordless.rate_limited']) {
    test(`${button}: ${id}`, async ({ page }) => {
      await refuse(page, '/auth/passwordless/start', challenge, id);
      await page.goto(`${appOrigin}/web/signin`);
      await email(page).fill('mailbox@example.com');
      await page.getByRole('button', { name: button, exact: true }).click();

      await expect(page.getByRole('alert')).toHaveText(text);
    });
  }
}

test('forgot password', async ({ page }) => {
  await refuse(page, '/auth/password/reset');
  await page.goto(`${appOrigin}/web/forgot-password`);
  await email(page).fill('mailbox@example.com');
  await page.getByRole('button', { name: 'Send reset instructions' }).click();

  await expect(page.getByRole('alert')).toHaveText(text);
});

test('a new password was not saved, and the form stays', async ({ page }) => {
  await refuse(page, '/auth/password/change');
  const token = jwt({ type: 'reset', email: 'mailbox@example.com' });
  await page.goto(`${appOrigin}/web/password/reset?token=${token}`);
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Save new password' }).click();

  await expect(page.getByRole('alert')).toHaveText(text);
  await expect(page.getByRole('button', { name: 'Save new password' })).toBeEnabled();
});
