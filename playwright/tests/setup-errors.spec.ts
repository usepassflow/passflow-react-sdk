import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { beginMagicLink, expiresAt, fillCredentials, MATCH_CODE, reject, setupPasswordless } from './passwordless-approval.helpers';

const setupText = 'This service is not set up correctly. Contact its administrator.';

test.beforeEach(({ page }) => setupPasswordless(page));

const expectSetupText = async (page: Page) => {
  await expect(page.getByText(setupText, { exact: true })).toBeVisible();
  await expect(page.getByText('Do not expose server diagnostics')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /try again/i })).toHaveCount(0);
};

test('A waiting tab whose code exchange is refused shows the setup text', async ({ page }) => {
  await page.route('**/auth/passwordless/start', (route) =>
    route.fulfill({ json: { challenge_id: 'row', expires_at: expiresAt, match_code: MATCH_CODE } }),
  );
  await page.route('**/auth/passwordless/status', (route) => route.fulfill({ json: { status: 'approved', code: 'authz-code' } }));
  await page.route('**/auth/pkce_exchange', (route) => reject(route, 'error.api.origin.not.allowed', 403));
  await beginMagicLink(page);
  await expect(page.getByTestId('passwordless-wait-failure')).toBeVisible();
  await expectSetupText(page);
});

for (const id of ['error.api.origin.not.allowed', 'error.api.app.cookie.requires.pkce']) {
  test(`App settings refused with ${id} show the setup text on the error screen`, async ({ page }) => {
    await page.route('**/app/settings', (route) => reject(route, id, 403));
    await page.goto('/web/signin');
    await expectSetupText(page);
    await expect(page.getByRole('button', { name: 'Go back', exact: true })).toBeVisible();
  });

  test(`A sign-in refused with ${id} shows the setup text on the form`, async ({ page }) => {
    await page.route('**/auth/login', (route) => reject(route, id, 403));
    await page.goto('/web/signin');
    await fillCredentials(page);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText(setupText);
    await expectSetupText(page);
  });
}
