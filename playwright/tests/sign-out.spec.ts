import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

const storybookUrl = 'http://localhost:6107';

const openStory = async (page: Page, id: string) => {
  await page.goto(`${storybookUrl}/iframe.html?id=${id}&viewMode=story`);
  await waitForStoryRendered(page);
  await expect(page.locator('#storybook-root')).not.toBeEmpty();
};

const expectAccessible = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).include('#storybook-root').analyze();
  expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
};

const signOutButton = (page: Page) => page.getByRole('button', { name: 'Sign out', exact: true });
const cancelButton = (page: Page) => page.getByRole('button', { name: 'Cancel', exact: true });

test.describe('LoginScreen sign-out state', () => {
  for (const viewport of [
    { name: 'desktop', width: 1280, height: 900 },
    { name: 'phone', width: 375, height: 812 },
  ]) {
    // REQ-6, REQ-7, REQ-8
    test(`the confirm screen shows the title, the account, Sign out and Cancel (${viewport.name})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openStory(page, 'components-loginscreen-sign-out--confirm');

      await expect(page.getByRole('heading', { name: 'Sign out of Acme Notes?' })).toBeVisible();
      await expect(page.getByTestId('sign-out-account')).toHaveText('alex@example.com');
      await expect(page.getByText(/Signed in as\s*alex@example\.com/)).toBeVisible();
      await expect(signOutButton(page)).toBeEnabled();
      await expect(cancelButton(page)).toBeEnabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await expectAccessible(page);
    });
  }

  // REQ-8
  test('Sign out is not focused on load, and Tab reaches Sign out then Cancel', async ({ page }) => {
    // A story without a play function: Confirm's play clicks both buttons and leaves focus on Cancel.
    await openStory(page, 'components-loginscreen-sign-out--confirm-no-account');

    await expect(signOutButton(page)).not.toBeFocused();
    await expect(cancelButton(page)).not.toBeFocused();

    let reached = false;
    for (let i = 0; i < 20 && !reached; i += 1) {
      await page.keyboard.press('Tab');
      reached = await signOutButton(page).evaluate((el) => el === document.activeElement);
    }
    expect(reached).toBe(true);
    await page.keyboard.press('Tab');
    await expect(cancelButton(page)).toBeFocused();
  });

  // REQ-6, REQ-7
  test('without an account the confirm screen has the generic title and no account line', async ({ page }) => {
    await openStory(page, 'components-loginscreen-sign-out--confirm-no-account');

    await expect(page.getByRole('heading', { name: 'Sign out?' })).toBeVisible();
    await expect(page.getByTestId('sign-out-account')).toHaveCount(0);
    await expect(page.getByText('Signed in as')).toHaveCount(0);
    await expect(signOutButton(page)).toBeVisible();
    await expect(cancelButton(page)).toBeVisible();
  });

  // REQ-12
  test('while signing out both buttons are locked and Sign out shows the busy label', async ({ page }) => {
    await openStory(page, 'components-loginscreen-sign-out--signing-out');

    const busy = page.getByRole('button', { name: 'Signing out…' });
    await expect(busy).toBeVisible();
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    await expect(signOutButton(page)).toHaveCount(0);
    await expect(cancelButton(page)).toBeDisabled();
    await expect(page.getByTestId('sign-out-screen')).toHaveAttribute('aria-busy', 'true');

    await busy.click({ force: true });
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: 'Signing out…' })).toBeVisible();
    await expectAccessible(page);
  });

  // REQ-11, REQ-13
  test('a failed sign-out shows its error as an alert and leaves both buttons usable', async ({ page }) => {
    await openStory(page, 'components-loginscreen-sign-out--confirm-error');

    await expect(page.getByRole('alert')).toHaveText("We couldn't sign you out. Try again.");
    await expect(signOutButton(page)).toBeEnabled();
    await expect(cancelButton(page)).toBeEnabled();
    await expectAccessible(page);
  });

  // REQ-14
  test('the dark theme story renders the confirm screen', async ({ page }) => {
    await openStory(page, 'components-loginscreen-sign-out--dark-theme');

    await expect(page.getByRole('heading', { name: 'Sign out of Acme Notes?' })).toBeVisible();
    await expect(signOutButton(page)).toBeVisible();
    await expect(cancelButton(page)).toBeVisible();
  });
});

test.describe('SignOutFlow stories', () => {
  // REQ-1, REQ-6, REQ-7, REQ-8
  test('Ready shows the confirm screen for the named app and account', async ({ page }) => {
    await openStory(page, 'flows-signoutflow--ready');

    await expect(page.getByRole('heading', { name: 'Sign out of Acme Notes?' })).toBeVisible();
    await expect(page.getByTestId('sign-out-screen')).toBeVisible();
    await expect(page.getByTestId('sign-out-account')).toHaveText('alex@example.com');
    await expect(signOutButton(page)).toBeEnabled();
    await expect(cancelButton(page)).toBeEnabled();
    await expectAccessible(page);
  });

  // REQ-2, REQ-11
  test('Ready shows the sign-out error when the server refuses the confirm', async ({ page }) => {
    await openStory(page, 'flows-signoutflow--ready');

    await signOutButton(page).click();

    await expect(page.getByRole('alert')).toHaveText("We couldn't sign you out. Try again.");
    await expect(signOutButton(page)).toBeEnabled();
    await expect(cancelButton(page)).toBeEnabled();
  });

  // REQ-6
  test('ReadyNoAppName shows the generic title', async ({ page }) => {
    await openStory(page, 'flows-signoutflow--ready-no-app-name');

    await expect(page.getByRole('heading', { name: 'Sign out?' })).toBeVisible();
    await expect(page.getByTestId('sign-out-screen')).toBeVisible();
    await expect(signOutButton(page)).toBeVisible();
  });

  // REQ-10
  test('Loading shows the loading state and no buttons', async ({ page }) => {
    await openStory(page, 'flows-signoutflow--loading');

    await expect(page.getByTestId('sign-out-loading')).toBeVisible();
    await expect(page.getByText('Loading…')).toBeVisible();
    await expect(signOutButton(page)).toHaveCount(0);
  });

  // REQ-10, REQ-9
  test('InfoFailed shows the load error with Try again and Cancel', async ({ page }) => {
    await openStory(page, 'flows-signoutflow--info-failed');

    await expect(page.getByTestId('sign-out-info-failed')).toBeVisible();
    await expect(page.getByText("We couldn't load this page. Try again.")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeEnabled();
    await expect(cancelButton(page)).toBeEnabled();
    await expect(signOutButton(page)).toHaveCount(0);
    await expectAccessible(page);
  });
});
