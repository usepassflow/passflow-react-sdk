import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { expectSignedIn, tokens } from './email-verification.helpers';
import { endpoint, failure, land, ok, runtime } from './enrollment-runtime.helpers';
import { waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

const openStory = async (page: Page, id: string) => {
  await page.goto(`${storybookUrl}/iframe.html?id=${id}&viewMode=story`);
  await waitForStoryRendered(page);
  const storyRoot = page.locator('#storybook-root');
  await expect(storyRoot).toBeVisible();
  await expect(storyRoot).not.toBeEmpty();
};

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

test('step-up dialog takes an eight-digit authenticator code', async ({ page }) => {
  await page.goto(`${storybookUrl}/iframe.html?id=components-upgradedialog--challenge&viewMode=story`);
  await waitForStoryRendered(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  const code = page.getByTestId('upgrade-dialog-code');

  await code.pressSequentially('12345678');

  await expect(code).toHaveValue('12345678');
  await expect(code).toHaveAttribute('maxlength', '8');
});

test('device-verify second factor hint names no fixed code length', async ({ page }) => {
  await openStory(page, 'components-loginscreen--device-second-factor');
  await expect(page.getByLabel('Authenticator code')).toBeVisible();

  await expect(page.getByText('Enter the code from your authenticator app.', { exact: true })).toBeVisible();
  await expect(page.getByText(/\d+-dig[i]t/)).toHaveCount(0);
});

test('recovery code field shows the twelve-character code format', async ({ page }) => {
  await runtime(page, 'verify');
  await land(page, 'verify');
  await page.getByRole('button', { name: 'Use recovery code', exact: true }).click();

  await expect(page.getByRole('textbox', { name: 'Recovery Code', exact: true })).toHaveAttribute(
    'placeholder',
    'XXXX-XXXX-XXXX',
  );
});

const recoverySubtitle = 'Enter one of your recovery codes, or a one-time code from your administrator';
const recoveryPath = '/auth/2fa/recovery';
const bypassCode = 'K7QM-2XRD-9WTB';
const recoveryField = (page: Page) => page.getByRole('textbox', { name: 'Recovery Code', exact: true });

const openRecovery = async (page: Page) => {
  await land(page, 'verify');
  await page.getByRole('button', { name: 'Use recovery code', exact: true }).click();
  await expect(recoveryField(page)).toBeVisible();
};

test('REQ-4 recovery screen says a one-time code from the administrator works too', async ({ page }) => {
  await runtime(page, 'verify');
  await land(page, 'verify');
  await expect(page.getByText(recoverySubtitle, { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Use recovery code', exact: true }).click();

  await expect(recoveryField(page)).toBeVisible();
  await expect(page.getByText(recoverySubtitle, { exact: true })).toBeVisible();
});

test('REQ-4 a XXXX-XXXX-XXXX bypass code posts as recovery_code with its dashes and the sign-in finishes', async ({ page }) => {
  const api = await runtime(page, 'verify');
  const response = tokens();
  await endpoint(page, recoveryPath, [ok(response)]);
  await openRecovery(page);

  await recoveryField(page).fill(bypassCode);
  await expect(recoveryField(page)).toHaveValue(bypassCode);
  await page.getByRole('button', { name: 'Verify', exact: true }).click();

  await expectSignedIn(page, response);
  const recoveries = api.posts.filter((post) => post.path === recoveryPath);
  expect(recoveries).toHaveLength(1);
  expect(recoveries[0]?.body).toMatchObject({ recovery_code: bypassCode });
  expect(api.count('/auth/2fa/verify')).toBe(0);
});

test('REQ-4 a bypass code typed in lower case is sent upper-cased', async ({ page }) => {
  const api = await runtime(page, 'verify');
  const response = tokens();
  await endpoint(page, recoveryPath, [ok(response)]);
  await openRecovery(page);

  await recoveryField(page).pressSequentially(bypassCode.toLowerCase());
  await page.getByRole('button', { name: 'Verify', exact: true }).click();

  await expectSignedIn(page, response);
  expect(api.posts.filter((post) => post.path === recoveryPath).map((post) => post.body.recovery_code))
    .toEqual([bypassCode]);
});

test('REQ-4 a refused bypass code reads as an invalid recovery code and stays on the screen', async ({ page }) => {
  const api = await runtime(page, 'verify');
  await endpoint(page, recoveryPath, [failure('error.2fa.recovery_code.invalid', 400)]);
  await openRecovery(page);

  await recoveryField(page).fill(bypassCode);
  await page.getByRole('button', { name: 'Verify', exact: true }).click();

  await expect(page.getByText('Invalid recovery code.', { exact: true })).toBeVisible();
  await expect(page.getByText('Private translated server diagnostic')).toHaveCount(0);
  await expect(recoveryField(page)).toBeVisible();
  expect(api.posts.filter((post) => post.path === recoveryPath)).toHaveLength(1);
});
