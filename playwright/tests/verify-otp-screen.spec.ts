import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, expiresAt, setupPasswordless } from './passwordless-approval.helpers';
import appSettings from './responses/app-settings-default.json';

const APP = 'app-the-user-started-on';
const email = 'mailbox@example.com';

const askForCode = async (page: Page, url: string, button: string, openForm = async () => {}) => {
  let starts = 0;
  await setupPasswordless(page, { pkce: false, magic: false });
  await page.route('**/auth/passwordless/start', (route) => {
    starts += 1;
    return route.fulfill({ json: { challenge_id: `row-${starts}`, expires_at: expiresAt } });
  });
  await page.goto(`${appOrigin}${url}`);
  await openForm();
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

test('goes to sign-in, for the same app, when no form opened the code screen', async ({ page }) => {
  await setupPasswordless(page, { pkce: false, magic: false });
  const search = new URLSearchParams({ appid: APP, type: 'passwordless', challenge_type: 'otp', challenge_id: 'row', email });
  await page.goto(`${appOrigin}/hosted/verify-challenge-otp?${search}`);
  await editEmail(page);
  await expect(page.getByRole('heading', { name: 'Sign In to your account' })).toBeVisible();
  const url = new URL(page.url());
  expect(url.pathname).toBe('/hosted/signin');
  expect(url.searchParams.get('appid')).toBe(APP);
  expect(url.searchParams.has('challenge_id')).toBe(false);
});

test('a phone number replaces the email of a code screen that no form opened', async ({ page }) => {
  await page.clock.install();
  await setupPasswordless(page, { pkce: false, magic: false });
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: {
        ...appSettings,
        active: true,
        pkce_enabled: false,
        force_passwordless_login: false,
        auth_strategies: [
          { type: 'internal', strategy: { identity: 'email', challenge: 'otp', transport: 'email' } },
          { type: 'internal', strategy: { identity: 'phone', challenge: 'otp', transport: 'sms' } },
        ],
      },
    }),
  );
  const starts: Record<string, unknown>[] = [];
  await page.route('**/auth/passwordless/start', (route) => {
    starts.push(route.request().postDataJSON());
    return route.fulfill({ json: { challenge_id: `row-${starts.length}`, expires_at: expiresAt } });
  });
  const attempt = { type: 'passwordless', challenge_type: 'otp', challenge_id: 'row', create_tenant: 'true', email };
  await page.goto(`${appOrigin}/hosted/verify-challenge-otp?${new URLSearchParams({ appid: APP, keep: 'this', ...attempt })}`);
  await editEmail(page);
  await expect(page.getByRole('heading', { name: 'Sign In to your account' })).toBeVisible();
  const { searchParams } = new URL(page.url());
  expect(searchParams.get('appid')).toBe(APP);
  expect(searchParams.get('keep')).toBe('this');
  for (const name of ['email', 'challenge_id']) expect(searchParams.has(name), name).toBe(false);

  const phone = '+14155552671';
  await page.getByRole('button', { name: 'Use phone' }).click();
  await page.getByLabel('Phone number', { exact: true }).fill(phone);
  await page.getByRole('button', { name: 'Sign In with SMS code', exact: true }).click();
  await expect(page.getByText('Verify your phone', { exact: true })).toBeVisible();
  await expect(page.getByText('We sent a code to your phone number', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: phone })).toBeVisible();
  await expect(page.getByText(email)).toHaveCount(0);

  await page.clock.runFor(31_000);
  await page.getByRole('button', { name: 'Resend' }).click();
  await expect.poll(() => starts.length).toBe(2);
  for (const body of starts) {
    expect(body).toMatchObject({ phone, challenge_type: 'otp' });
    expect(body).not.toHaveProperty('email');
  }
});

test.describe('on a memory router', () => {
  test('goes back to sign-in', async ({ page }) => {
    await askForCode(page, '/in-app?router=memory', 'Sign In with email code');
    await editEmail(page);
    await expect(page.getByRole('heading', { name: 'Sign In to your account' })).toBeVisible();
  });

  test('goes back to sign-up, also after a new code was sent', async ({ page }) => {
    await page.clock.install();
    await askForCode(page, '/in-app?router=memory', 'Sign Up with email code', async () => {
      await page.getByRole('link', { name: 'Sign Up' }).click();
    });
    await page.clock.runFor(31_000);
    const resent = page.waitForResponse('**/auth/passwordless/start');
    await page.getByRole('button', { name: 'Resend' }).click();
    await resent;
    await editEmail(page);
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  });
});

test.describe('on a hash history the app owns', () => {
  const heading = (page: Page, name: string) => page.getByRole('heading', { name });

  test('goes back to sign-up, also after a new code was sent', async ({ page }) => {
    await page.clock.install();
    await askForCode(page, '/in-app?router=controlled-hash#/signup?keep=this', 'Sign Up with email code');
    await page.clock.runFor(31_000);
    await page.getByRole('button', { name: 'Resend' }).click();
    await expect(page).toHaveURL(/challenge_id=row-2/);
    await editEmail(page);
    await expect(heading(page, 'Create your account')).toBeVisible();
    const { hash } = new URL(page.url());
    expect(hash).toContain('/signup?');
    expect(hash).toContain('keep=this');
    expect(hash).not.toContain('challenge_id');
  });

  test('goes back to sign-in', async ({ page }) => {
    await askForCode(page, '/in-app?router=controlled-hash#/signin', 'Sign In with email code');
    await editEmail(page);
    await expect(heading(page, 'Sign In to your account')).toBeVisible();
  });

  test('goes to sign-in when no form opened the code screen', async ({ page }) => {
    await setupPasswordless(page, { pkce: false, magic: false });
    const search = new URLSearchParams({ type: 'passwordless', challenge_type: 'otp', challenge_id: 'row', email });
    await page.goto(`${appOrigin}/in-app?router=controlled-hash#/verify-challenge-otp?${search}`);
    await editEmail(page);
    await expect(heading(page, 'Sign In to your account')).toBeVisible();
  });
});

test('the code screen says where the code went and how to get another', async ({ page }) => {
  await askForCode(page, `/hosted/signin?appid=${APP}`, 'Sign In with email code');
  await expect(page.getByText('We sent a code to your email address', { exact: true })).toBeVisible();
  await expect(page.getByText("Didn't receive a code?")).toBeVisible();
});
