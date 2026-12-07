import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const storybook = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

// The agreed copy, written out here: the catalog's own constants are what is under test.
const entryLabel = 'Sign In with SSO';
const emailTitle = 'Sign In with SSO';
const emailSubtitle = 'Enter your work email to continue';
const emailLabel = 'Email';
const continueLabel = 'Continue';
const backToSignIn = 'Back to sign in';
const pickerTitle = 'Choose how to sign in';
const useDifferentEmail = 'Use a different email';
const emailInvalid = 'Enter a valid email address.';
const notAvailable = "SSO isn't set up for this email.";
const ambiguous = 'More than one SSO connection matches this email. Enter your email again and choose one.';
const ssoFailed = "We couldn't start SSO sign-in. Try again later.";

const openStory = async (page: Page, name: string) => {
  const id = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  // Storybook's own audit stays off: it would run during the test's checks, and two audits cannot run on one page at once.
  await page.goto(`${storybook}/iframe.html?id=components-loginscreen--${id}&viewMode=story&globals=a11y.manual:!true`);
  await waitForStoryRendered(page);
  const storyRoot = page.locator('#storybook-root');
  await expect(storyRoot).toBeVisible();
  await expect(storyRoot).not.toBeEmpty();
  // The theme class arrives after the first render and the colours follow through CSS transitions.
  await expect(page.locator('html')).toHaveClass(/storybook-passflow-(light|dark|brand)/);
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => !(animation instanceof CSSTransition) || animation.playState !== 'running'),
  );
  return storyRoot;
};

const entry = (page: Page) => page.getByRole('button', { name: entryLabel, exact: true });
const emailField = (page: Page) => page.getByRole('textbox', { name: emailLabel, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const connectionList = (page: Page) => page.getByRole('list').filter({ has: button(page, 'Acme Okta') });

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('expected the element to have a box');
  return box;
};

const expectBelow = async (lower: Locator, upper: Locator) => {
  const [lowerBox, upperBox] = [await boxOf(lower), await boxOf(upper)];
  expect(lowerBox.y).toBeGreaterThanOrEqual(upperBox.y + upperBox.height);
};

// Rendering without browser errors and the accessibility audit of every one of these stories are in
// login-screen.spec.ts, which walks the whole LoginScreen catalog. Each test here walks several stories on one page.
test.describe('LoginScreen SSO states', () => {
  // A test opens up to eight stories: 30 s, plus 10 s for each story, as the catalog test budgets them.
  test.describe.configure({ timeout: 30_000 + 8 * 10_000 });

  test('the entry shows under the other sign-in methods, with its label', async ({ page }) => {
    for (const name of ['SsoEntry', 'SsoEntryWithProviders', 'SsoEntryWithProviderGrid', 'SsoEntryDarkTheme']) {
      await test.step(name, async () => {
        await openStory(page, name);
        await expect(entry(page)).toBeEnabled();
        await expect(entry(page)).toHaveText(entryLabel);
      });
    }

    await test.step('SsoEntryDarkTheme uses the dark theme', async () => {
      await expect(page.locator('html')).toHaveClass(/storybook-passflow-dark/);
    });

    await test.step('SsoEntryWithProvider: under the social button', async () => {
      await openStory(page, 'SsoEntryWithProvider');
      await expect(entry(page)).toBeEnabled();
      await expectBelow(entry(page), page.getByRole('button').filter({ hasText: /google/i }));
    });

    await test.step('SsoEntryPasskeyOnly: under the passkey button', async () => {
      await openStory(page, 'SsoEntryPasskeyOnly');
      await expect(entry(page)).toBeEnabled();
      await expectBelow(entry(page), button(page, 'Sign In with a Passkey'));
    });

    await test.step('SsoEntryBusy: locked while the form is busy', async () => {
      await openStory(page, 'SsoEntryBusy');
      await expect(entry(page)).toBeVisible();
      await expect(entry(page)).toBeDisabled();
    });

    await test.step("SsoEntryCustomLabel: the caller's label replaces the default", async () => {
      await openStory(page, 'SsoEntryCustomLabel');
      await expect(button(page, 'Continue with your company account')).toBeVisible();
      await expect(entry(page)).toHaveCount(0);
    });
  });

  test('the email step shows its field, locks while resolving and announces an error', async ({ page }) => {
    await test.step('SsoEmail: title, subtitle, field and both actions', async () => {
      await openStory(page, 'SsoEmail');
      await expect(page.getByRole('heading', { name: emailTitle, exact: true })).toBeVisible();
      await expect(page.getByText(emailSubtitle, { exact: true })).toBeVisible();
      await expect(emailField(page)).toBeEnabled();
      await expect(button(page, backToSignIn)).toBeEnabled();
    });

    await test.step('SsoEmail: Continue is disabled while empty and enabled once an address is typed', async () => {
      await emailField(page).fill('');
      await expect(button(page, continueLabel)).toBeDisabled();
      await emailField(page).fill('ada@acme.example');
      await expect(button(page, continueLabel)).toBeEnabled();
    });

    await test.step('SsoEmailResolving: the field and the way back are locked', async () => {
      await openStory(page, 'SsoEmailResolving');
      await expect(emailField(page)).toBeDisabled();
      await expect(button(page, backToSignIn)).toBeDisabled();
      await expect(page.getByRole('button', { disabled: false })).toHaveCount(0);
    });

    await test.step('SsoEmailError: the message is announced and tied to the field', async () => {
      await openStory(page, 'SsoEmailError');
      await expect(page.getByRole('alert')).toHaveText(emailInvalid);
      await expect(emailField(page)).toHaveAccessibleDescription(emailInvalid);
      await expect(emailField(page)).toBeEnabled();
      await expect(button(page, backToSignIn)).toBeEnabled();
    });

    await test.step('SsoEmailLongError: the longest message wraps inside a 320 px wide page', async () => {
      await page.setViewportSize({ width: 320, height: 900 });
      await openStory(page, 'SsoEmailLongError');
      const alert = page.getByRole('alert');
      await expect(alert).toHaveText(ambiguous);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      const box = await boxOf(alert);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
    });
  });

  test('the picker lists the connections, locks while starting and announces an error', async ({ page }) => {
    await test.step('SsoPicker: one button per connection and the way back', async () => {
      await openStory(page, 'SsoPicker');
      await expect(page.getByRole('heading', { name: pickerTitle, exact: true })).toBeVisible();
      const list = connectionList(page);
      await expect(list).toHaveAccessibleName(/\S/);
      await expect(list.getByRole('button')).toHaveCount(2);
      await expect(list.getByRole('button', { name: 'Acme Okta', exact: true })).toBeEnabled();
      await expect(list.getByRole('button', { name: 'Acme Entra ID', exact: true })).toBeEnabled();
      await expect(button(page, useDifferentEmail)).toBeEnabled();
    });

    await test.step('SsoPickerStarting: every connection and the way back are locked', async () => {
      await openStory(page, 'SsoPickerStarting');
      await expect(button(page, 'Acme Okta')).toBeDisabled();
      await expect(button(page, 'Acme Entra ID')).toBeDisabled();
      await expect(button(page, useDifferentEmail)).toBeDisabled();
      await expect(page.getByRole('button', { disabled: false })).toHaveCount(0);
    });

    await test.step('SsoPickerError: the message is announced and the connections stay pressable', async () => {
      await openStory(page, 'SsoPickerError');
      await expect(page.getByRole('alert')).toHaveText(ssoFailed);
      await expect(button(page, 'Acme Okta')).toBeEnabled();
      await expect(button(page, 'Acme Entra ID')).toBeEnabled();
      await expect(button(page, useDifferentEmail)).toBeEnabled();
    });

    await test.step('SsoPickerMany: five connections fit in a 320 px wide page', async () => {
      await page.setViewportSize({ width: 320, height: 900 });
      await openStory(page, 'SsoPickerMany');
      const buttons = connectionList(page).getByRole('button');
      await expect(buttons).toHaveCount(5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      for (const connection of await buttons.all()) {
        await expect(connection).toBeVisible();
        const box = await boxOf(connection);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
      }
    });
  });

  test('the not-available state shows the message and both ways back', async ({ page }) => {
    await openStory(page, 'SsoNotAvailable');

    await expect(page.getByRole('alert')).toContainText(notAvailable);
    await expect(button(page, useDifferentEmail)).toBeEnabled();
    await expect(button(page, backToSignIn)).toBeEnabled();
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });
});
