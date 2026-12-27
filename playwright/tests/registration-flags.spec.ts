import path from 'node:path';
import type { Page } from '@playwright/test';
/* eslint-disable quotes */
import { expect, test } from '../fixture';
import appSettings from './responses/app-settings.json';

const mockSettings = async (page: Page, settings: Record<string, unknown>) => {
  await page.route('**/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/passflow-settings.json') }),
  );
  await page.route('**/app/settings', (route) => route.fulfill({ json: settings }));
};

test('registration_allowed:false hides the Sign Up link on sign-in', async ({ page }) => {
  await mockSettings(page, { ...appSettings, registration_allowed: false });
  await page.goto('http://localhost:5173/web/signin');
  await expect(page.getByRole('button', { name: 'Sign In with a Passkey' })).toBeVisible();
  await expect(page.getByText("Don't have an account?")).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign Up' })).toHaveCount(0);
});

test('registration_allowed:false shows a closed note on sign-up instead of the form', async ({ page }) => {
  await mockSettings(page, { ...appSettings, registration_allowed: false });
  await page.goto('http://localhost:5173/web/signup');
  await expect(page.getByRole('heading', { name: 'Registration not available', exact: true })).toBeVisible();
  await expect(page.getByText('Passflow is not accepting new registrations.', { exact: true })).toBeVisible();
  await expect(page.getByText('For Passflow', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Already have an account?')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign In' })).toHaveAttribute('href');
  await expect(page.locator('input#email_or_username')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign Up with a Passkey' })).toHaveCount(0);
});

for (const name of [undefined, '', '  ']) {
  test(`the closed note names nobody with application_name: ${JSON.stringify(name)}`, async ({ page }) => {
    await mockSettings(page, {
      ...appSettings,
      registration_allowed: false,
      login_app_theme: { ...appSettings.login_app_theme, application_name: name },
    });
    await page.goto('http://localhost:5173/web/signup');
    await expect(page.getByRole('heading', { name: 'Registration not available', exact: true })).toBeVisible();
    await expect(page.getByText('New registrations are not accepted here.', { exact: true })).toBeVisible();
  });
}

test('the closed note keeps a long name without spaces in the card at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await mockSettings(page, {
    ...appSettings,
    registration_allowed: false,
    login_app_theme: { ...appSettings.login_app_theme, application_name: 'Acme'.repeat(20) },
  });
  await page.goto('http://localhost:5173/web/signup');
  const message = page.getByText(/ is not accepting new registrations\.$/);
  await expect(message).toBeVisible();
  const [card, text] = await Promise.all([
    page.getByTestId('sign-up-closed').locator('.passflow-form-container').boundingBox(),
    message.boundingBox(),
  ]);
  if (!card || !text) throw new Error('the closed note has no box');
  expect(text.x).toBeGreaterThanOrEqual(card.x);
  expect(text.x + text.width).toBeLessThanOrEqual(card.x + card.width);
  expect(await message.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

const passwordlessOnly = {
  ...appSettings,
  registration_allowed: true,
  passwordless_registration_allowed: false,
  force_passwordless_login: false,
  auth_strategies: appSettings.auth_strategies.filter(
    ({ strategy }) => !('challenge' in strategy) || strategy.challenge !== 'password',
  ),
};

test('passwordless-only apps can keep sign-in but close sign-up', async ({ page }) => {
  await mockSettings(page, passwordlessOnly);
  await page.goto('http://localhost:5173/web/signin');
  await expect(page.getByRole('button', { name: 'Sign In with a Passkey' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign Up' })).toHaveCount(0);

  await page.goto('http://localhost:5173/web/signup');
  await expect(page.getByText('Passflow is not accepting new registrations.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign In' })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Sign Up/i })).toHaveCount(0);
  await expect(page.locator('form')).toHaveCount(0);
});

test('a social provider keeps sign-up open on its own', async ({ page }) => {
  await mockSettings(page, {
    ...passwordlessOnly,
    auth_strategies: [...passwordlessOnly.auth_strategies, { type: 'fim', strategy: { fim_type: 'google' } }],
  });
  await page.goto('http://localhost:5173/web/signup');
  await expect(page.getByRole('button', { name: /google/i })).toBeVisible();
  await expect(page.getByTestId('sign-up-closed')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /passkey|email link|sms code|^sign up$/i })).toHaveCount(0);
});

for (const flag of [true, undefined]) {
  test(`passwordless sign-up stays open with passwordless_registration_allowed: ${flag}`, async ({ page }) => {
    await mockSettings(page, { ...passwordlessOnly, passwordless_registration_allowed: flag });
    await page.goto('http://localhost:5173/web/signup');
    await expect(page.getByRole('button', { name: 'Sign Up with a Passkey' })).toBeVisible();
    await expect(page.getByTestId('sign-up-closed')).toHaveCount(0);
  });
}

test('passwordless_registration_allowed:false offers only password sign-up', async ({ page }) => {
  await mockSettings(page, {
    ...appSettings,
    passwordless_registration_allowed: false,
    force_passwordless_login: false,
    security_keys: 'sign_in',
  });
  await page.goto('http://localhost:5173/web/signup');
  await expect(page.locator('input#password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign Up with a Passkey' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign Up with a Security Key' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign Up with email link' })).toHaveCount(0);
  await expect(page.getByText('Passwordless experience')).toHaveCount(0);
  await page.getByRole('button', { name: 'Use phone' }).click();
  await expect(page.getByRole('button', { name: 'Sign Up with SMS code' })).toHaveCount(0);
});

test('missing registration flags keep the Sign Up link', async ({ page }) => {
  const { registration_allowed: _r, passwordless_registration_allowed: _p, ...withoutFlags } = appSettings;
  await mockSettings(page, withoutFlags);
  await page.goto('http://localhost:5173/web/signin');
  await expect(page.getByText("Don't have an account? Sign Up")).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign Up' })).toHaveAttribute('href');
});

test('missing registration flags show the normal sign-up form', async ({ page }) => {
  const { registration_allowed: _r, passwordless_registration_allowed: _p, ...withoutFlags } = appSettings;
  await mockSettings(page, withoutFlags);
  await page.goto('http://localhost:5173/web/signup');
  await expect(page.getByRole('button', { name: 'Sign Up with a Passkey' })).toBeVisible();
  await expect(page.getByTestId('sign-up-closed')).toHaveCount(0);
});

test('passwordless_registration_allowed:false with force_passwordless_login keeps password sign-up only', async ({ page }) => {
  await mockSettings(page, {
    ...appSettings,
    passwordless_registration_allowed: false,
    force_passwordless_login: true,
    security_keys: 'sign_in',
  });
  await page.goto('http://localhost:5173/web/signup');
  await expect(page.locator('input#password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign Up with a Passkey' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign Up with a Security Key' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign Up with email link' })).toHaveCount(0);
  await expect(page.getByText('Passwordless experience')).toHaveCount(0);
  await page.getByRole('button', { name: 'Use phone' }).click();
  await expect(page.getByRole('button', { name: 'Sign Up with SMS code' })).toHaveCount(0);
});
