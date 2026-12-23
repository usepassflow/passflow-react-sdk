import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, expiresAt, setupPasswordless } from './passwordless-approval.helpers';

const APP = 'app-the-user-started-on';
const email = 'mailbox@example.com';

const askForCode = async (page: Page, url: string, button: string) => {
  let starts = 0;
  await setupPasswordless(page, { pkce: false, magic: false });
  await page.route('**/auth/passwordless/start', (route) => {
    starts += 1;
    return route.fulfill({ json: { challenge_id: `row-${starts}`, expires_at: expiresAt } });
  });
  await page.goto(`${appOrigin}${url}`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: button, exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeVisible();
};

const editEmail = (page: Page) => page.getByRole('button', { name: email }).click();

test.describe('editing the email on the code screen', () => {
  for (const [screen, button, heading] of [
    ['signin', 'Sign In with email code', 'Sign In to your account'],
    ['signup', 'Sign Up with email code', 'Create your account'],
  ] as const) {
    test(`goes back to ${screen}, for the same app`, async ({ page }) => {
      await askForCode(page, `/hosted/${screen}?appid=${APP}`, button);
      await editEmail(page);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      const url = new URL(page.url());
      expect(url.pathname).toBe(`/hosted/${screen}`);
      expect(url.searchParams.get('appid')).toBe(APP);
    });
  }

  test('goes back to sign-in after a new code was sent', async ({ page }) => {
    await page.clock.install();
    await askForCode(page, `/hosted/signin?appid=${APP}`, 'Sign In with email code');
    await page.clock.runFor(31_000);
    await page.getByRole('button', { name: 'Resend' }).click();
    await expect(page).toHaveURL(/challenge_id=row-2/);
    await editEmail(page);
    await expect(page.getByRole('heading', { name: 'Sign In to your account' })).toBeVisible();
  });

  test('goes back to sign-in on a hash router', async ({ page }) => {
    await askForCode(page, `/hosted?appid=${APP}&router=hash#/signin`, 'Sign In with email code');
    await editEmail(page);
    await expect(page.getByRole('heading', { name: 'Sign In to your account' })).toBeVisible();
    expect(new URL(page.url()).hash).toContain('/signin');
  });
});

test('the code screen says where the code went and how to get another', async ({ page }) => {
  await askForCode(page, `/hosted/signin?appid=${APP}`, 'Sign In with email code');
  await expect(page.getByText('We sent a code to your email address', { exact: true })).toBeVisible();
  await expect(page.getByText("Didn't receive a code?")).toBeVisible();
});
