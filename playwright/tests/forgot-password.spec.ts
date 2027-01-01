import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { corsHeaders } from './enrollment-contract.helpers';
import { waitForRequestsSoFar } from './network.helpers';

const passwordChangeNotice = 'You must change your password before you can sign in. Reset your password to continue.';

const openForgotPassword = async (page: Page, search: Record<string, string>) => {
  await page.route('**/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/passflow-settings.json') }),
  );
  await page.route('**/app/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/app-settings.json') }),
  );
  await page.goto(`http://localhost:5173/web/forgot-password?${new URLSearchParams(search)}`);
  await expect(page.getByText('Forgot password?', { exact: true })).toBeVisible();
};

const identifier = (page: Page) => page.locator('input#email_or_username');
const sendButton = (page: Page) => page.getByRole('button', { name: 'Send reset instructions' });

test.describe('forgot password after a forced password change', () => {
  test('shows the notice with the identifier filled in and the button enabled', async ({ page }) => {
    await openForgotPassword(page, {
      default_method: 'email_or_username',
      email: 'jack@example.com',
      reason: 'password_change_required',
    });

    await expect(identifier(page)).toHaveValue('jack@example.com');
    await expect(page.getByRole('status').filter({ hasText: passwordChangeNotice })).toBeVisible();
    await expect(sendButton(page)).toBeEnabled();
  });

  for (const reason of ['expired', 'password_change_required ', 'PASSWORD_CHANGE_REQUIRED', 'Call support at 555-0100']) {
    test(`shows no notice and no URL text for reason "${reason}"`, async ({ page }) => {
      await openForgotPassword(page, {
        default_method: 'email_or_username',
        email: 'jack@example.com',
        reason,
        message: 'Your account is locked. Call support at 555-0100.',
      });

      await expect(page.getByText(passwordChangeNotice)).toHaveCount(0);
      await expect(page.locator('.passflow-login-screen-note')).toHaveCount(0);
      await expect(page.getByText(/Call support/)).toHaveCount(0);
      await expect(page.getByText(/account is locked/)).toHaveCount(0);
    });
  }

  test('never shows text taken from the URL beside its own notice', async ({ page }) => {
    await openForgotPassword(page, {
      default_method: 'email_or_username',
      email: 'jack@example.com',
      reason: 'password_change_required',
      notice: 'Your account is locked. Call support at 555-0100.',
      message: 'Your account is locked. Call support at 555-0100.',
    });

    await expect(page.getByRole('status').filter({ hasText: passwordChangeNotice })).toBeVisible();
    await expect(page.getByText(/Call support/)).toHaveCount(0);
  });
});

test('forgot password announces a refused request', async ({ page }) => {
  await page.route('**/auth/password/reset', (route) =>
    route.fulfill({
      status: 500,
      headers: corsHeaders,
      json: { error: { id: 'api.internal_server_error', message: 'Internal server error.', status: 500, location: '', time: '' } },
    }),
  );
  await openForgotPassword(page, { default_method: 'email_or_username', email: 'jack@example.com' });
  await sendButton(page).click();

  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again later.');
});

test('forgot password says when the app does not use passwords, and the way back to sign-in stays', async ({ page }) => {
  const error = { id: 'error.request.challenge.unsupported.by.app', message: 'Raw server message.', status: 401, location: '', time: '' };
  await page.route('**/auth/password/reset', (route) => route.fulfill({ status: 401, headers: corsHeaders, json: { error } }));
  await openForgotPassword(page, { default_method: 'email_or_username', email: 'jack@example.com' });
  await sendButton(page).click();

  await expect(page.getByRole('alert')).toHaveText("This service doesn't use passwords. Sign in another way.");
  await page.getByRole('link', { name: 'Sign In', exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/web/signin');
});

test.describe('forgot password identifier', () => {
  test('is named by its label', async ({ page }) => {
    await openForgotPassword(page, { default_method: 'email_or_username' });

    await expect(page.getByLabel('Email', { exact: true })).toHaveId('email_or_username');
  });

  test('accepts a username and sends it as the username', async ({ page }) => {
    await page.route('**/auth/password/reset', (route) =>
      route.fulfill({ headers: corsHeaders, json: {} }),
    );
    await openForgotPassword(page, { default_method: 'email_or_username' });

    await identifier(page).fill('jack_r');
    await expect(sendButton(page)).toBeEnabled();

    const reset = page.waitForRequest('**/auth/password/reset');
    await sendButton(page).click();
    expect((await reset).postDataJSON()).toMatchObject({ username: 'jack_r' });
  });

  test('enables the button for a prefilled username without typing', async ({ page }) => {
    await openForgotPassword(page, { default_method: 'email_or_username', username: 'jack_r' });

    await expect(identifier(page)).toHaveValue('jack_r');
    await expect(sendButton(page)).toBeEnabled();
  });
});

test.describe('forgot password empty identifier', () => {
  test('disables the button once a prefilled identifier is cleared', async ({ page }) => {
    await openForgotPassword(page, { default_method: 'email_or_username', email: 'jack@example.com' });
    await expect(sendButton(page)).toBeEnabled();

    await identifier(page).fill('');

    await expect(sendButton(page)).toBeDisabled();
  });

  test('disables the button after typing and deleting on an empty form', async ({ page }) => {
    await openForgotPassword(page, { default_method: 'email_or_username' });

    await identifier(page).pressSequentially('j');
    await expect(sendButton(page)).toBeEnabled();
    await identifier(page).press('Backspace');

    await expect(sendButton(page)).toBeDisabled();
  });

  test('disables the button once a prefilled phone number is cleared', async ({ page }) => {
    await openForgotPassword(page, { default_method: 'phone', phone: '+447700900123' });
    await expect(sendButton(page)).toBeEnabled();

    await page.locator('input#phone').fill('');

    await expect(sendButton(page)).toBeDisabled();
  });
});

test.describe('forgot password phone', () => {
  test('shows a phone number from the URL and sends it', async ({ page }) => {
    await page.route('**/auth/password/reset', (route) => route.fulfill({ headers: corsHeaders, json: {} }));
    await openForgotPassword(page, { default_method: 'phone', phone: '+447700900123' });

    const field = page.locator('input#phone');
    await expect(field).toHaveValue(/^\+44[\d\s]+$/);
    expect((await field.inputValue()).replace(/\D/g, '')).toBe('447700900123');
    await expect(sendButton(page)).toBeEnabled();

    const reset = page.waitForRequest((request) => request.url().endsWith('/auth/password/reset') && request.method() === 'POST');
    await sendButton(page).click();
    expect((await reset).postDataJSON()).toMatchObject({ phone: '+447700900123' });
  });

  test('switching country drops the prefilled number', async ({ page }) => {
    const sent: unknown[] = [];
    await page.route('**/auth/password/reset', (route) => {
      if (route.request().method() === 'POST') sent.push(route.request().postDataJSON());
      return route.fulfill({ headers: corsHeaders, json: {} });
    });
    await openForgotPassword(page, { default_method: 'phone', phone: '+447700900123' });
    await expect(sendButton(page)).toBeEnabled();

    await page.getByRole('button', { name: 'Select country, current GB' }).click();
    await page.locator('[role="option"][title="Germany"]').click();

    await expect(page.locator('input#phone')).toHaveValue(/^\+49\s?$/);
    await expect(sendButton(page)).toBeDisabled();
    await sendButton(page).click({ force: true });
    expect(sent).toEqual([]);
  });
});

test.describe('forgot password sends only the shown identifier', () => {
  const resetRequest = (page: Page) =>
    page.waitForRequest((request) => request.url().endsWith('/auth/password/reset') && request.method() === 'POST');

  test('an email form sends no phone number from the URL', async ({ page }) => {
    await page.route('**/auth/password/reset', (route) => route.fulfill({ headers: corsHeaders, json: {} }));
    await openForgotPassword(page, { default_method: 'email_or_username', email: 'jack@example.com', phone: '+447700900123' });
    await expect(page.locator('input#phone')).toHaveCount(0);

    const reset = resetRequest(page);
    await sendButton(page).click();
    const body = (await reset).postDataJSON();
    expect(body).toMatchObject({ email: 'jack@example.com' });
    expect(body).not.toHaveProperty('phone');
    expect(body).not.toHaveProperty('username');

    await expect(page).toHaveURL((url) => url.pathname === '/web/forgot-password/success');
    expect(new URL(page.url()).searchParams.get('phone')).toBeNull();
  });

  test('a phone form sends no email from the URL', async ({ page }) => {
    await page.route('**/auth/password/reset', (route) => route.fulfill({ headers: corsHeaders, json: {} }));
    await openForgotPassword(page, { default_method: 'phone', phone: '+447700900123', email: 'jack@example.com' });
    await expect(identifier(page)).toHaveCount(0);

    const reset = resetRequest(page);
    await sendButton(page).click();
    const body = (await reset).postDataJSON();
    expect(body).toMatchObject({ phone: '+447700900123' });
    expect(body).not.toHaveProperty('email');
    expect(body).not.toHaveProperty('username');

    await expect(page).toHaveURL((url) => url.pathname === '/web/forgot-password/success');
    expect(new URL(page.url()).searchParams.get('email')).toBeNull();
  });
});

test.describe('back to sign in from forgot password', () => {
  const parent = { state: 'parent-state', parent_challenge_id: 'parent-row' };

  test('the parent request survives the way there and back', async ({ page }) => {
    await openForgotPassword(page, { default_method: 'email_or_username' });
    await page.goto(`http://localhost:5173/web/signin?${new URLSearchParams(parent)}`);
    await page.locator('label div').click();
    await page.getByRole('link', { name: 'Forgot password' }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/web/forgot-password');
    await page.getByRole('link', { name: 'Sign In' }).click();

    await expect(page).toHaveURL((url) => url.pathname === '/web/signin');
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject(parent);
  });
});

test.describe('forgot password with the Enter key', () => {
  const open = async (page: Page, search: Record<string, string>) => {
    const sent: unknown[] = [];
    await page.route('**/auth/password/reset', async (route) => {
      if (route.request().method() === 'POST') sent.push(route.request().postDataJSON());
      await route.fulfill({ headers: corsHeaders, json: {} });
    });
    await openForgotPassword(page, search);
    return sent;
  };
  const expectSuccess = (page: Page) => expect(page).toHaveURL((url) => url.pathname === '/web/forgot-password/success');

  for (const [name, method, field, typed, body] of [
    ['an email', 'email_or_username', 'input#email_or_username', 'jack@example.com', { email: 'jack@example.com' }],
    ['a username', 'email_or_username', 'input#email_or_username', 'jack_r', { username: 'jack_r' }],
    ['a phone number', 'phone', 'input#phone', '+447700900123', { phone: '+447700900123' }],
  ] as const) {
    test(`sends ${name} once`, async ({ page }) => {
      const sent = await open(page, { default_method: method });
      await page.locator(field).fill(typed);
      await expect(sendButton(page)).toBeEnabled();
      await page.locator(field).press('Enter');
      await expectSuccess(page);
      expect(sent).toEqual([expect.objectContaining(body)]);
    });
  }

  for (const [name, method, field, typed] of [
    ['an empty field', 'email_or_username', 'input#email_or_username', ''],
    ['a phone number that is too short', 'phone', 'input#phone', '+44770'],
  ] as const) {
    test(`sends nothing for ${name}`, async ({ page }) => {
      const sent = await open(page, { default_method: method });
      await page.locator(field).fill(typed);
      await expect(sendButton(page)).toBeDisabled();
      await page.locator(field).press('Enter');
      await page.locator('form.passflow-form').evaluate((form: HTMLFormElement) => form.requestSubmit());
      await waitForRequestsSoFar(page);
      expect(sent).toEqual([]);
    });
  }

  test('two quick presses send one request', async ({ page }) => {
    const sent = await open(page, { default_method: 'email_or_username', email: 'jack@example.com' });
    await expect(sendButton(page)).toBeEnabled();
    await page.locator('input#email_or_username').focus();
    await Promise.all([page.keyboard.press('Enter'), page.keyboard.press('Enter'), page.keyboard.press('Enter')]);
    await expectSuccess(page);
    expect(sent).toHaveLength(1);
  });

  test('Enter in the search for a country sends nothing', async ({ page }) => {
    const sent = await open(page, { default_method: 'phone', phone: '+447700900123' });
    await expect(sendButton(page)).toBeEnabled();
    await page.getByRole('button', { name: 'Select country, current GB' }).click();
    await page.getByRole('combobox', { name: 'Search countries' }).press('Enter');
    await waitForRequestsSoFar(page);
    expect(sent).toEqual([]);
    await expect(page.getByRole('combobox', { name: 'Search countries' })).toBeVisible();
  });
});
