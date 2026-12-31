import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { button } from './cookie-app.helpers';
import {
  codeInput,
  codeStep,
  endpointFor,
  jwt,
  password,
  setupEmailFlow,
  submitCredentials,
} from './email-verification.helpers';
import { screen, signInToFactor } from './enrollment-contract.helpers';
import { endpoint, failure, finish, paths, runtime, savedOverCopy, showCodes } from './enrollment-runtime.helpers';
import { err, mockRoute } from './push-runtime.helpers';

// The app is turned off, or the sign-in request belongs to another app: nothing the user types here can finish it.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const text = "This sign-in can't be finished here. Go back to the app and start again.";

const expectText = async (page: Page) => {
  await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
  await expect(button(page, 'Start again')).toHaveCount(0);
};

for (const [id, status] of [
  ['error.app.inactive', 400],
  ['error.app.parent.mismatch', 403],
] as const) {
  const refusal = () => err(status, id);

  for (const flow of ['signin', 'signup'] as const) {
    test(`${flow} refused with ${id} sends the user back to the app and marks no field`, async ({ page }) => {
      await setupEmailFlow(page);
      const attempts = await mockRoute(page, endpointFor(flow), 'POST', refusal);
      await submitCredentials(page, flow);
      await expectText(page);
      expect(attempts).toHaveLength(1);
    });
  }

  test(`a reset email refused with ${id} sends the user back to the app`, async ({ page }) => {
    await setupEmailFlow(page);
    await mockRoute(page, '/auth/password/reset', 'POST', refusal);
    await page.goto('/web/forgot-password?default_method=email_or_username&email=jack@example.com');
    await button(page, 'Send reset instructions').click();
    await expectText(page);
  });

  test(`a new password refused with ${id} sends the user back to the app`, async ({ page }) => {
    await setupEmailFlow(page);
    await mockRoute(page, '/auth/password/change', 'POST', refusal);
    await page.goto(`/web/password/reset?token=${jwt({ type: 'password_reset' })}`);
    await page.getByLabel('New password', { exact: true }).fill(password);
    await button(page, 'Save new password').click();
    await expectText(page);
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });

  test(`an emailed code refused with ${id} sends the user back to the app`, async ({ page }) => {
    await setupEmailFlow(page);
    await mockRoute(page, '/auth/login', 'POST', () => ({ json: codeStep() }));
    await mockRoute(page, '/auth/validate', 'POST', refusal);
    await submitCredentials(page, 'signin');
    await codeInput(page).fill('123456');
    await expect(page.getByText(text, { exact: true })).toBeVisible();
  });

  test(`a second factor refused with ${id} ends the sign-in and sends the user back to the app`, async ({ page }) => {
    await runtime(page, 'verify');
    await endpoint(page, paths.verify, [failure(id, status)]);
    await signInToFactor(page);
    await page.getByRole('textbox', { name: 'Verification code', exact: true }).fill('123456');
    await expect(screen(page, 'ended')).toContainText(text);
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });

  test(`a first setup that is saved before ${id} still says that it is saved`, async ({ page }) => {
    await runtime(page, 'direct');
    await endpoint(page, paths.verify, [failure(id, status)]);
    await signInToFactor(page);
    await showCodes(page);
    await finish(page);
    await expect(screen(page, 'ended')).toContainText(savedOverCopy);
  });
}
