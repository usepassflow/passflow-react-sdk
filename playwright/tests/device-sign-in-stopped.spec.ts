import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';

test('"Request stopped" is ready for Enter: Try again has the focus and opens the code form', async ({ page }) => {
  await page.route('**/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/passflow-settings.json') }),
  );
  await page.route('**/app/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/app-settings.json') }),
  );
  await page.route('**/oidc/device/info?**', (route) =>
    route.fulfill({ status: 500, json: { error: 'server_error', error_description: 'unavailable' } }),
  );

  await page.goto('http://localhost:5173/device?user_code=WDJB-MJHT');
  await expect(page.getByRole('heading', { name: 'Request stopped' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
});

const openDevice = async (page: Page, methods: { password: boolean; passkey: boolean }) => {
  await page.route('**/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/passflow-settings.json') }),
  );
  await page.route('**/app/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/app-settings.json') }),
  );
  await page.route('**/oidc/device/info?**', (route) =>
    route.fulfill({
      json: { mode: 'consent', user_code: 'WDJB-MJHT', app_name: 'Notes', csrf_token: 'csrf-device', methods },
    }),
  );
  await page.goto('http://localhost:5173/device?user_code=WDJB-MJHT');
};

const expectTurnedOff = async (page: Page) => {
  await expect(page.getByTestId('device-mode-disabled')).toContainText('This sign-in method is turned off. Sign in another way.');
  await expect(page.getByRole('heading', { name: 'Request stopped' })).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
};

/** Signs in with a password that the app stopped taking after the page opened. */
const signInWithTurnedOffPassword = async (page: Page, methods: { password: boolean; passkey: boolean }) => {
  await page.route('**/oidc/device/authenticate', (route) => {
    methods.password = false;
    return route.fulfill({
      status: 401,
      json: { error: 'access_denied', reason: 'error.request.challenge.unsupported.by.app', error_description: 'Raw text.' },
    });
  });
  await openDevice(page, methods);
  await page.getByLabel('Email', { exact: true }).fill('ada@example.com');
  await page.getByLabel('Password', { exact: true }).fill('example-password');
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
};

test('a sign-in the app no longer takes stops the page and says the method is turned off', async ({ page }) => {
  await signInWithTurnedOffPassword(page, { password: true, passkey: false });

  await expectTurnedOff(page);
});

test('a password that is turned off leaves the passkey on the page', async ({ page }) => {
  await signInWithTurnedOffPassword(page, { password: true, passkey: true });

  await expect(page.getByText('This sign-in method is turned off. Sign in another way.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve with a Passkey', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Request stopped' })).toHaveCount(0);
});

test('a code for an app with no way to sign in here stops the page', async ({ page }) => {
  await openDevice(page, { password: false, passkey: false });

  await expectTurnedOff(page);
});
