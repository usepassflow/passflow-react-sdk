import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { jwt, successUrl } from './email-verification.helpers';
import { factorChallenge, factorPaths, signInToFactor } from './enrollment-contract.helpers';
import { land, runtime, showCodes } from './enrollment-runtime.helpers';
import { factorBoundary, mockRoute, startPushLogin } from './push-runtime.helpers';
import appSettings from './responses/app-settings.json';
import defaultAppSettings from './responses/app-settings-default.json';

// The admin panel's Login Appearance: the application name and the primary colour reach the embedded screens.
const theme = (name: string) => ({
  ...appSettings.login_app_theme,
  application_name: name,
  color_scheme: 'light',
  light_style: { ...appSettings.login_app_theme.light_style, primary_color: '#D6336C' },
});

const withAppearance = async (page: Page, name: string) => {
  await page.route('**/settings', (route) => route.fulfill({ path: path.join(__dirname, './responses/passflow-settings.json') }));
  await page.route('**/app/settings', (route) =>
    route.fulfill({ json: { ...appSettings, force_passwordless_login: false, login_app_theme: theme(name) } }),
  );
};

test('sign-in names the app from Login Appearance', async ({ page }) => {
  await withAppearance(page, 'Acme Notes');
  await page.goto('http://localhost:5173/web/signin');
  await expect(page.getByText('To Acme Notes', { exact: true })).toBeVisible();
  await expect(page.getByText(/Madappgang/)).toHaveCount(0);
});

test('sign-up names the app from Login Appearance', async ({ page }) => {
  await withAppearance(page, 'Acme Notes');
  await page.goto('http://localhost:5173/web/signup');
  await expect(page.getByText('For Acme Notes', { exact: true })).toBeVisible();
  await expect(page.getByText(/Madappgang/)).toHaveCount(0);
});

test('an app with no application name shows no made-up name', async ({ page }) => {
  await withAppearance(page, '');
  await page.goto('http://localhost:5173/web/signin');
  await expect(page.getByText('Sign In to your account', { exact: true })).toBeVisible();
  await expect(page.getByText(/Madappgang/)).toHaveCount(0);
});

test('the primary colour from Login Appearance colours the embedded sign-in button', async ({ page }) => {
  await withAppearance(page, 'Acme Notes');
  await page.goto('http://localhost:5173/web/signin');
  await expect
    .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--passflow-primary-color')))
    .toBe('#D6336C');
  // An empty form keeps the button disabled and grey: fill it so the enabled colour shows.
  await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
  await page.getByLabel('Password', { exact: true }).fill('Str0ngPassword!724');
  await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toHaveCSS('background-color', 'rgb(214, 51, 108)');
});

const logo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' fill='red'/%3E%3C/svg%3E";

for (const [screen, address, heading] of [
  ['forgot-password', '/web/forgot-password?default_method=email_or_username', 'Forgot password?'],
  ['reset email sent', '/web/forgot-password/success?email=mailbox%40example.com', 'Check your email'],
  [
    'emailed code',
    '/web/verify-challenge-otp?email=mailbox%40example.com&challenge_type=otp&type=passwordless&challenge_id=row',
    'Verify your email',
  ],
  [
    'magic link sent',
    '/web/verify-challenge-magic-link?email=mailbox%40example.com&challenge_type=magic_link&type=passwordless',
    'Check your email',
  ],
  ['passkeys', '/passkeys', 'Passkeys'],
] as const) {
  test(`the logo on the ${screen} screen carries the application name`, async ({ page }) => {
    const appearance = theme('Acme Notes');
    await withAppearance(page, 'Acme Notes');
    await page.route('**/app/settings', (route) =>
      route.fulfill({
        json: {
          ...appSettings,
          security_keys: 'off',
          login_app_theme: { ...appearance, light_style: { ...appearance.light_style, logo_url: logo } },
        },
      }),
    );
    await page.route(/\/user\/passkey(?:\?.*)?$/, (route) => route.fulfill({ json: [] }));
    await page.addInitScript(
      ([access, refresh, id]) => {
        if (window.location.pathname !== '/passkeys') return;
        localStorage.setItem('access', access);
        localStorage.setItem('refresh', refresh);
        localStorage.setItem('id_token', id);
      },
      [jwt({ type: 'access', aud: ['test_app_id'] }), jwt({ type: 'refresh' }), jwt({ type: 'id_token' })] as const,
    );
    await page.goto(`http://localhost:5173${address}`);
    await expect(page.getByRole('heading', { name: heading, level: 1, exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Acme Notes logo', exact: true })).toBeVisible();
  });
}

// The second-factor screens wear the app's look: its logo, its custom CSS and its choice to hide "Powered by".
test.describe('second-factor screens keep the app look', () => {
  const poweredBy = /powered by/i;

  /** The app the sign-in helpers serve, with or without a look of its own. Registered last, so it answers. */
  const serveApp = (page: Page, branded: boolean) =>
    page.route('**/app/settings', (route) =>
      route.fulfill({
        json: {
          ...defaultAppSettings,
          active: true,
          pkce_enabled: false,
          force_passwordless_login: false,
          defaults: { redirect: successUrl },
          auth_strategies: [{ strategy: { identity: 'email', challenge: 'password', transport: 'none' }, type: 'internal' }],
          login_app_theme: {
            ...defaultAppSettings.login_app_theme,
            application_name: 'Acme Notes',
            color_scheme: 'light',
            remove_passflow_logo: branded,
            light_style: {
              ...defaultAppSettings.login_app_theme.light_style,
              logo_url: branded ? logo : '',
              custom_css: branded ? '#passflow-wrapper { text-indent: 3px; }' : '',
            },
          },
        },
      }),
    );

  const expectAppLook = async (page: Page) => {
    await expect(page.locator(`#passflow-wrapper img[src="${logo}"]`)).toBeVisible();
    await expect(page.getByText(poweredBy)).toHaveCount(0);
    await expect(page.locator('#passflow-wrapper')).toHaveCSS('text-indent', '3px');
  };

  const openCodeScreen = async (page: Page, branded: boolean) => {
    await runtime(page, 'verify');
    await serveApp(page, branded);
    await signInToFactor(page);
    await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
  };

  test('the two-factor code screen shows the app logo, its custom CSS and no "Powered by"', async ({ page }) => {
    await openCodeScreen(page, true);
    await expectAppLook(page);
  });

  test('the two-factor code screen of an app with no look of its own keeps "Powered by" and no app logo', async ({
    page,
  }) => {
    await openCodeScreen(page, false);
    await expect(page.getByText(poweredBy)).toBeVisible();
    await expect(page.locator(`img[src="${logo}"]`)).toHaveCount(0);
    await expect(page.locator('#passflow-wrapper')).toHaveCSS('text-indent', '0px');
  });

  test('the setup recovery-codes screen shows the app logo, its custom CSS and no "Powered by"', async ({ page }) => {
    await runtime(page, 'direct');
    await serveApp(page, true);
    await land(page, 'direct');
    await showCodes(page);
    await expect(page.getByRole('heading', { name: 'Save Your Recovery Codes' })).toBeVisible();
    await expectAppLook(page);
  });

  test('the push waiting screen shows the app logo, its custom CSS and no "Powered by"', async ({ page }) => {
    await factorBoundary(page);
    await mockRoute(page, factorPaths.challenge, 'POST', () => ({
      json: factorChallenge({
        method: 'push_webpush',
        suggested_method: 'push_webpush',
        challenge_id: 'push-row',
        number_match: '482190',
        expires_in_seconds: 118,
        alternative_methods: ['totp'],
      }),
    }));
    await mockRoute(page, '/v2/auth/2fa/push/status', 'POST', () => ({ json: { status: 'pending' } }));
    await serveApp(page, true);
    await startPushLogin(page);
    await expect(page.getByRole('img', { name: 'Number to enter: 4 8 2 1 9 0' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Waiting for approval…');
    await expectAppLook(page);
  });
});
