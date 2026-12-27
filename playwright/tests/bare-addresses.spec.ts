import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin } from './email-verification.helpers';
import appSettings from './responses/app-settings-default.json';
import settings from './responses/passflow-settings.json';

// Every address of the flow, opened without the query its links and forms give it.
const strategy = (identity: 'email' | 'phone') => ({
  strategy: { identity, challenge: 'password', transport: 'none' },
  type: 'internal',
});
const setup = async (page: Page, identities: Array<'email' | 'phone'> = ['email']) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/settings', (route) => route.fulfill({ json: settings }));
  await page.route('**/settings/password', (route) => route.fulfill({ json: settings.password_policy }));
  await page.route('**/app/settings', (route) =>
    route.fulfill({ json: { ...appSettings, active: true, auth_strategies: identities.map(strategy) } }),
  );
  return errors;
};

for (const path of [
  '/verify-challenge-otp',
  '/verify-challenge-magic-link',
  '/forgot-password/success',
  '/password/reset',
  '/invitation',
  '/two-factor-verify',
  '/two-factor-setup',
  '/two-factor-setup-magic-link',
]) {
  test(`${path} with no query goes to the sign-in`, async ({ page }) => {
    const errors = await setup(page);
    await page.goto(`${appOrigin}/web${path}?kept=1`);
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
    expect(new URL(page.url()).pathname).toMatch(/\/signin$/);
    expect(new URL(page.url()).searchParams.get('kept')).toBe('1');
    expect(errors).toEqual([]);
  });
}

test('/push-approval with no query says that the request cannot be read', async ({ page }) => {
  const errors = await setup(page);
  await page.goto(`${appOrigin}/web/push-approval`);
  await expect(page.getByTestId('push-approval-invalid')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const { identities, field } of [
  { identities: ['email', 'phone'], field: 'input#email_or_username' },
  { identities: ['phone'], field: 'input#phone' },
] as const) {
  for (const query of ['', '?default_method=other']) {
    test(`/forgot-password${query} asks for what the sign-in asks first: ${identities[0]}`, async ({ page }) => {
      const errors = await setup(page, [...identities]);
      await page.goto(`${appOrigin}/web/forgot-password${query}`);
      await expect(page.locator(field)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Send reset instructions' })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
}
