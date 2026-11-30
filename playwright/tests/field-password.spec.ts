import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

const openStory = async (page: Page, id: string) => {
  await page.goto(`${storybookUrl}/iframe.html?id=components-fieldpassword--${id}&viewMode=story`);
  await waitForStoryRendered(page);
  const storyRoot = page.locator('#storybook-root');
  await expect(storyRoot).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
};

const lengthRule = /At least \d+ characters/;

test.describe('FieldPassword rules follow the policy', () => {
  test('each policy lists the rules it enforces and no others', async ({ page }) => {
    await page.goto(`${storybookUrl}/iframe.html?id=components-fieldpassword--all-password-fields&viewMode=story`);
    await waitForStoryRendered(page);
    const policy = (name: string) => page.getByRole('region', { name, exact: true });
    for (const name of ['FullPolicy', 'LengthNotRestricted', 'LengthOnly', 'NoRequirements', 'RestrictedZeroMinimum']) {
      await expect(policy(name).getByLabel('Password', { exact: true })).toBeVisible();
    }

    await test.step('FullPolicy: a restricted minimum and required classes show both lines', async () => {
      const field = policy('FullPolicy');
      await expect.soft(field.getByText('At least 8 characters', { exact: true })).toBeVisible();
      await expect.soft(field.getByText('Must contain a number, lowercase letter, and uppercase letter', { exact: true })).toBeVisible();
    });

    await test.step('LengthNotRestricted: an unrestricted minimum shows no length line', async () => {
      const field = policy('LengthNotRestricted');
      await expect.soft(field.getByText('Must contain a number', { exact: true })).toBeVisible();
      await expect.soft(field.getByText(lengthRule)).toHaveCount(0);
    });

    await test.step('LengthOnly: no required class shows no "Must contain" line', async () => {
      const field = policy('LengthOnly');
      await expect.soft(field.getByText('At least 8 characters', { exact: true })).toBeVisible();
      await expect.soft(field.getByText(/Must contain/)).toHaveCount(0);
    });

    await test.step('NoRequirements: a policy that enforces neither lists no rules', async () => {
      const field = policy('NoRequirements');
      await expect.soft(field.getByText(lengthRule)).toHaveCount(0);
      await expect.soft(field.getByText(/Must contain/)).toHaveCount(0);
      await expect.soft(field.locator('.passflow-password-validation')).toHaveCount(0);
    });

    await test.step('RestrictedZeroMinimum: a restricted minimum of zero shows no length line', async () => {
      const field = policy('RestrictedZeroMinimum');
      await expect.soft(field.getByText('Must contain a number, lowercase letter, and uppercase letter', { exact: true })).toBeVisible();
      await expect.soft(field.getByText(lengthRule)).toHaveCount(0);
    });
  });

  test('typing still marks a met rule', async ({ page }) => {
    await openStory(page, 'length-only');
    await page.getByLabel('Password', { exact: true }).fill('longenough');
    await expect(page.locator('p.passflow-password-validation-item--success')).toHaveText('At least 8 characters');
  });
});
