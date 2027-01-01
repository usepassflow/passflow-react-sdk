import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

test.use({ viewport: { width: 390, height: 844 } });

const openStory = async (page: Page, name: string) => {
  const id = `components-loginscreen-device-access--${name}`;
  await page.goto(`http://localhost:6107/iframe.html?id=${id}&viewMode=story&globals=a11y.manual:!true`);
  await waitForStoryRendered(page);
};

const checkPhone = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const { violations } = await auditStory(page);
  expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
};

const receives = (page: Page) => page.getByRole('list', { name: 'This service will receive' });
const emailLabel = 'See your email address';
const email = (page: Page) => page.getByRole('switch', { name: emailLabel, exact: true });
const toggleEmail = (page: Page) => page.getByText(emailLabel, { exact: true }).click();
const hint = 'Turn on at least one permission to continue.';

const approve = (page: Page) => page.getByRole('button', { name: 'Approve this device' });
const stopped = 'Not approved yet. Review the access below.';

const expectReviewFocus = async (page: Page, text: string | RegExp) => {
  const line = page.locator(':focus');
  await expect(line).toHaveText(text);
  await expect(approve(page)).toBeVisible();
  await expect(approve(page)).not.toBeFocused();
  expect(
    await line.evaluate((node) =>
      Boolean(node.closest('[aria-live="assertive"], [aria-live="polite"], [role="alert"], [role="status"], [role="log"]')),
    ),
  ).toBe(false);
};

test('one-tap switches announce claims only while selected', async ({ page }) => {
  await openStory(page, 'one-tap-approval');
  await expect(page.getByRole('switch')).toHaveCount(3);
  await expect(page.getByTestId('access-scope-openid').getByRole('switch')).toHaveCount(0);
  await expect(email(page)).toBeChecked();
  await expect(email(page)).toHaveAccessibleDescription(/email.*email_verified/s);
  const row = page.getByTestId('access-scope-email');
  await expect(row.getByRole('list').getByRole('listitem')).toHaveText(['email', 'email_verified']);
  await checkPhone(page);
  await toggleEmail(page);
  await expect(row.getByRole('list')).toHaveCount(0);
  await expect(email(page)).not.toHaveAccessibleDescription(/email_verified/);
  await toggleEmail(page);
  await expect(row.getByRole('listitem')).toHaveText(['email', 'email_verified']);
});

test('full login opens approval on the signed-in line', async ({ page }) => {
  await openStory(page, 'signed-in-approval');
  await expectReviewFocus(page, /Signed in as\s*jack@example\.com/i);
  await expect(page.getByText(stopped)).toHaveCount(0);
  await expect(approve(page)).toBeEnabled();
  await checkPhone(page);
});

test('a stopped tap focuses the review message without a live announcement', async ({ page }) => {
  await openStory(page, 'unseen-claims-review');
  await expectReviewFocus(page, stopped);
  await expect(page.getByRole('heading', { name: 'This service will receive' })).toBeVisible();
  await expect(receives(page).getByRole('listitem')).toHaveText(['Your subscription plan']);
  await expect(email(page)).toHaveCount(0);
  await expect(page.getByTestId('access-scope-email').getByRole('listitem')).toHaveText(['email', 'email_verified']);
  await expect(page.getByRole('switch')).toHaveCount(1);
  await checkPhone(page);
  await page.getByText('Stay connected', { exact: true }).click();
  await expect(receives(page)).toBeVisible();
  await expect(approve(page)).toBeEnabled();
});

test('approval locks the button and choices while submitting', async ({ page }) => {
  await openStory(page, 'approving-with-choices');
  await expect(page.getByRole('button', { name: /Approving|Approve this device/ })).toBeDisabled();
  await expect(page.getByRole('switch')).toHaveCount(3);
  for (const choice of await page.getByRole('switch').all()) await expect(choice).toBeDisabled();
});

test('claims without scopes keep the labelled list', async ({ page }) => {
  await openStory(page, 'claims-only-no-scopes');
  await expect(page.getByRole('switch')).toHaveCount(0);
  await expect(receives(page).getByRole('listitem')).toHaveText(['Your subscription plan', 'department']);
  await expect(approve(page)).toBeEnabled();
});

test('approval explains why it is disabled until a scope is selected', async ({ page }) => {
  await openStory(page, 'no-scope-on');
  await expect(approve(page)).toBeDisabled();
  await expect(approve(page)).toHaveAccessibleDescription(hint);
  await expect(page.getByText(hint, { exact: true })).toBeVisible();
  await toggleEmail(page);
  await expect(approve(page)).toBeEnabled();
  await expect(approve(page)).not.toHaveAccessibleDescription(hint);
  await toggleEmail(page);
  await expect(approve(page)).toBeDisabled();
});

test('an empty selection locks both shortcuts but accepts credentials', async ({ page }) => {
  await openStory(page, 'one-tap-no-scope-on');
  const address = page.getByLabel('Email', { exact: true });
  const password = page.getByLabel('Password', { exact: true });
  await address.fill('ada@example.com');
  await password.fill('example-password');
  await expect(address).toHaveValue('ada@example.com');
  await expect(password).toHaveValue('example-password');
  const actions = ['Approve', 'Approve with a Passkey'].map((name) => page.getByRole('button', { name, exact: true }));
  for (const action of actions) {
    await expect(action).toBeDisabled();
    await expect(action).toHaveAccessibleDescription(hint);
  }
  await expect(page.getByText(hint, { exact: true })).toBeVisible();
  await toggleEmail(page);
  for (const action of actions) {
    await expect(action).toBeEnabled();
    await expect(action).not.toHaveAccessibleDescription(hint);
  }
});

test('approval for a Passflow app focuses identity and omits both claim lists', async ({ page }) => {
  await openStory(page, 'passflow-app-no-claims');
  await expectReviewFocus(page, /Signed in as\s*jack@example\.com/i);
  await expect(email(page)).toBeChecked();
  await expect(page.getByTestId('access-scope-email').getByRole('list')).toHaveCount(0);
  await expect(page.getByText('This service will receive')).toHaveCount(0);
  await expect(receives(page)).toHaveCount(0);
});
