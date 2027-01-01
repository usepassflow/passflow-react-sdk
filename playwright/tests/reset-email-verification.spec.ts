import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import {
  appOrigin, codeInput, codeStep, errorBody, expectSignedIn, jwt, password,
  setupEmailFlow, successUrl, tokens,
} from './email-verification.helpers';

const resetToken = (continuation: boolean) => jwt({
  type: 'password_reset',
  ...(continuation ? { registration_continuation: 'mailbox' } : {}),
});

test.beforeEach(async ({ page }) => {
  await setupEmailFlow(page);
});

for (const continuation of [true, false]) {
  const kind = continuation ? 'continuation' : 'ordinary reset';
  const submitLabel = continuation ? 'Create account' : 'Save new password';

  test(`REQ-8 REQ-9 ${kind}: a valid password signs in and redirects instead of only reporting changed`, async ({ page }) => {
    const grant = resetToken(continuation);
    const response = tokens();
    await page.route('**/auth/password/change', (route) => route.fulfill({ json: response }));
    await page.goto(`${appOrigin}/web/password/reset?token=${grant}`);
    await expect(page.getByRole('heading', { name: continuation ? 'Create your password' : 'Reset password' })).toBeVisible();
    await page.locator('#password').fill(password);
    const request = page.waitForRequest('**/auth/password/change');
    await page.getByRole('button', { name: submitLabel, exact: true }).click();

    const change = await request;
    expect(change.method()).toBe('POST');
    expect(change.postDataJSON()).toMatchObject({ password });
    await expectSignedIn(page, response);
  });

  // Migrated from src/components/form/reset-password/__tests__/reset-password-second-factor.test.tsx.
  test(`REQ-9 ${kind}: a second factor goes to the 2FA page, never the success redirect`, async ({ page }) => {
    const redirects: string[] = [];
    page.on('request', (request) => {
      if (request.url().startsWith(successUrl)) redirects.push(request.url());
    });
    await page.route('**/auth/password/change', (route) => route.fulfill({
      json: { tfa_token: 'reset-second-factor', requires_2fa: true },
    }));
    await page.goto(`${appOrigin}/web/password/reset?token=${resetToken(continuation)}`);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: submitLabel, exact: true }).click();
    await expect(page).toHaveURL(/\/web\/two-factor-verify(?:\?|$)/);
    expect(redirects).toEqual([]);
  });
}

for (const action of ['verify', 'back'] as const) {
  test(`REQ-10 reset code step has no resend and supports ${action}`, async ({ page }) => {
    const response = tokens();
    const grant = resetToken(true);
    await page.route('**/auth/password/change', (route) => route.fulfill({ json: codeStep('reset-challenge') }));
    await page.route('**/auth/validate', (route) => route.fulfill({ json: response }));
    await page.goto(`${appOrigin}/web/password/reset?token=${grant}`);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();

    await expect(codeInput(page)).toBeVisible();
    await expect(page.getByRole('button', { name: /Resend code/ })).toHaveCount(0);
    await expect(page).toHaveURL(`${appOrigin}/web/password/reset?token=${grant}`);
    if (action === 'verify') {
      const request = page.waitForRequest('**/auth/validate');
      await codeInput(page).fill('123456');
      expect((await request).postDataJSON()).toMatchObject({ challenge_id: 'reset-challenge', otp: '123456' });
      await expectSignedIn(page, response);
    } else {
      await page.getByRole('button', { name: 'Back to sign in' }).click();
      await expect(page).toHaveURL(/\/web\/signin(?:\?|$)/);
      await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    }
  });
}

test('REQ-17 password/change 429 says the password was saved and to try again later', async ({ page }) => {
  const raw = 'Unhelpful internal rate-limit detail.';
  await page.route('**/auth/password/change', (route) => route.fulfill({
    status: 429, json: errorBody('error.verification.code.rate_limited', raw, 429, '/auth/password/change'),
  }));
  await page.goto(`${appOrigin}/web/password/reset?token=${resetToken(true)}`);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();

  // The contract fixes the meaning, not an alert role or an exact heading.
  // A status screen may repeat "password saved" in its heading and detail.
  const hasVisibleText = async (pattern: RegExp) => {
    for (const match of await page.getByText(pattern).all()) {
      if (await match.isVisible()) return true;
    }
    return false;
  };
  await expect.poll(() => hasVisibleText(/password.*(saved|changed)/i)).toBe(true);
  await expect.poll(() => hasVisibleText(/(?:try|wait).*(?:again|later|minutes)/i)).toBe(true);
  await expect(page.getByRole('button', { name: 'Back to sign in' })).toBeVisible();
  await expect(page.getByText(raw, { exact: true })).toHaveCount(0);
  expect(page.url()).not.toContain(successUrl);
});

test('REQ-17 reset failure uses safe copy and unlocks the form for a retry', async ({ page }) => {
  const raw = 'Database or reset grant implementation detail.';
  await page.route('**/auth/password/change', (route) => route.fulfill({
    status: 500, json: errorBody('error.unlisted', raw, 500, '/auth/password/change'),
  }));
  await page.goto(`${appOrigin}/web/password/reset?token=${resetToken(false)}`);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Save new password', exact: true }).click();

  await expect(page.getByRole('alert')).toHaveText("We couldn't save your password. Try again.");
  await expect(page.getByText(raw, { exact: true })).toHaveCount(0);
  await expect(page.locator('#password')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Save new password', exact: true })).toBeEnabled();
});

test('a new password for an app that does not use passwords says so, and asks for no new link', async ({ page }) => {
  const id = 'error.request.challenge.unsupported.by.app';
  await page.route('**/auth/password/change', (route) => route.fulfill({
    status: 401, json: errorBody(id, 'Raw server message.', 401, '/auth/password/change'),
  }));
  await page.goto(`${appOrigin}/web/password/reset?token=${resetToken(false)}`);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Save new password', exact: true }).click();

  await expect(page.getByRole('alert')).toHaveText("This service doesn't use passwords. Sign in another way.");
  await expect(page.getByText(/request a new one/i)).toHaveCount(0);
});

test('a new account in an app for invited people only is refused with what to do, and the form can be sent again', async ({ page }) => {
  const response = tokens();
  let changes = 0;
  await page.route('**/auth/password/change', (route) => {
    changes += 1;
    if (changes > 1) return route.fulfill({ json: response });
    return route.fulfill({
      status: 403,
      json: errorBody('error.app.registration.by.invitation.only', 'Raw server message.', 403, '/auth/password/change'),
    });
  });
  await page.goto(`${appOrigin}/web/password/reset?token=${resetToken(true)}`);
  await page.locator('#password').fill(password);
  const submit = page.getByRole('button', { name: 'Create account', exact: true });
  await submit.click();

  await expect(page.getByRole('alert')).toHaveText(
    'You need an invitation to create an account here. If you have one, open it again in 15 minutes.',
  );
  await submit.click();
  await expectSignedIn(page, response);
  expect(changes).toBe(2);
});

test('back to sign in keeps the parent request and drops the reset token', async ({ page }) => {
  const parent = { state: 'parent-state', parent_challenge_id: 'parent-row' };
  await page.route('**/auth/password/change', (route) => route.fulfill({ json: codeStep('reset-challenge') }));
  await page.goto(`${appOrigin}/web/password/reset?${new URLSearchParams({ token: resetToken(true), ...parent })}`);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByRole('button', { name: 'Back to sign in' }).click();

  await expect(page).toHaveURL((url) => url.pathname === '/web/signin');
  const search = Object.fromEntries(new URL(page.url()).searchParams);
  expect(search).toMatchObject(parent);
  expect(search).not.toHaveProperty('token');
});

test.describe('a 403 after the new password was sent', () => {
  const raw = 'Raw server message about the reset.';
  const savedText = 'Your new password is saved. Go back to the service and sign in with your new password.';
  const saveRefused = async (page: Page, id: string) => {
    await page.route('**/auth/password/change', (route) => route.fulfill({
      status: 403, json: errorBody(id, raw, 403, '/auth/password/change'),
    }));
    await page.goto(`${appOrigin}/web/password/reset?token=${resetToken(false)}`);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: 'Save new password', exact: true }).click();
  };

  test('a saved password that needs a new sign-in ends on the saved screen without a session', async ({ page }) => {
    const departures: string[] = [];
    page.on('request', (request) => {
      if (request.url().startsWith(successUrl)) departures.push(request.url());
    });
    await saveRefused(page, 'error.reset.password_saved.sign_in_again');

    await expect(page.getByRole('heading', { name: 'Password saved', exact: true })).toBeVisible();
    await expect(page.getByText(savedText, { exact: true })).toBeVisible();
    await expect(page.locator('.passflow-login-screen-success')).toHaveText(savedText);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page.locator('input[type="password"], #password')).toHaveCount(0);
    await expect(page.getByText(raw)).toHaveCount(0);
    await expect(page).toHaveURL((url) => url.pathname === '/web/password/reset');
    expect(departures).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('access'))).toBeNull();
  });

  test('another error id keeps the form and says the link is the problem', async ({ page }) => {
    await saveRefused(page, 'error.unlisted');

    await expect(page.getByRole('alert')).toContainText(/link/i);
    await expect(page.locator('#password')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Password saved' })).toHaveCount(0);
    await expect(page.getByText(savedText)).toHaveCount(0);
    await expect(page.getByText(raw)).toHaveCount(0);
  });
});

for (const continuation of [false, true]) {
  test(`a login refused after ${continuation ? 'a continued sign-up keeps the form' : 'the reset shows the text and Log in'}`, async ({ page }) => {
    const text = `Ask your manager for access. ${'Long'.repeat(100)}`;
    await page.setViewportSize({ width: 320, height: 800 });
    await page.route('**/auth/password/change', (route) => route.fulfill({
      status: 403, json: errorBody('error.api.login_gate.refused', text, 403, '/auth/password/change'),
    }));
    await page.goto(`${appOrigin}/web/password/reset?token=${resetToken(continuation)}&state=parent-state&parent_challenge_id=parent-row`);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: continuation ? 'Create account' : 'Save new password', exact: true }).click();

    const title = page.getByRole('heading', { name: 'Your password is changed', exact: true });
    if (continuation) {
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(page.locator('#password')).toBeVisible();
      await expect(title).toHaveCount(0);
      return;
    }
    await expect(title).toBeVisible();
    await expect(page.getByText(text, { exact: true })).toBeVisible();
    await expect(page.locator('#password')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/web/signin' && !url.searchParams.has('token'));
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
      parent_challenge_id: 'parent-row',
      prompt: 'login',
    });
  });
}

test.describe('a server that only changes the password', () => {
  const change = async (page: Page, answer: Record<string, unknown>, search = '') => {
    await page.route('**/auth/password/change', (route) => route.fulfill({ json: { status: 'password_changed', ...answer } }));
    await page.goto(`${appOrigin}/web/password/reset?token=${resetToken(false)}${search}`);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: 'Save new password', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your password is changed', exact: true })).toBeVisible();
  };

  test('says so, signs nobody in, and the login that follows ends where the reset link leads', async ({ page }) => {
    const redirect_url = `${successUrl}?from=reset`;
    const response = tokens();
    const departures: string[] = [];
    page.on('request', (request) => {
      if (request.url().startsWith(successUrl)) departures.push(request.url());
    });
    await page.route('**/auth/redirect/check', (route) => route.fulfill({ json: { redirect_url } }));
    await page.route('**/auth/login', (route) => route.fulfill({ json: response }));
    await change(page, { redirect_url });

    await expect(page.getByText('Log in with your new password.', { exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('#password')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('access'))).toBeNull();
    expect(departures).toEqual([]);

    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/web/signin' && !url.searchParams.has('token'));
    await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expectSignedIn(page, response);
    expect(new URL(page.url()).searchParams.get('from')).toBe('reset');
  });

  test('keeps the login request on the way to the login page', async ({ page }) => {
    await change(page, {}, '&state=parent-state&parent_challenge_id=parent-row');
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/web/signin');
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
      state: 'parent-state',
      parent_challenge_id: 'parent-row',
    });
  });
});
