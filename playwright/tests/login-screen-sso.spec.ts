import AxeBuilder from '@axe-core/playwright';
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

const stories = [
  'SsoEntry',
  'SsoEntryWithProvider',
  'SsoEntryWithProviders',
  'SsoEntryWithProviderGrid',
  'SsoEntryPasskeyOnly',
  'SsoEntryBusy',
  'SsoEntryCustomLabel',
  'SsoEntryDarkTheme',
  'SsoEmail',
  'SsoEmailResolving',
  'SsoEmailError',
  'SsoEmailLongError',
  'SsoEmailDarkTheme',
  'SsoPicker',
  'SsoPickerMany',
  'SsoPickerStarting',
  'SsoPickerError',
  'SsoPickerDarkTheme',
  'SsoNotAvailable',
] as const;

type StoryName = (typeof stories)[number];

const openStory = async (page: Page, name: StoryName) => {
  const id = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  await page.goto(`${storybook}/iframe.html?id=components-loginscreen--${id}&viewMode=story`);
  await waitForStoryRendered(page);
  const storyRoot = page.locator('#storybook-root');
  await expect(storyRoot).toBeVisible();
  await expect(storyRoot).not.toBeEmpty();
  // The theme class arrives after the first render and the colours follow through CSS
  // transitions; an audit before that reads a half-themed page.
  await expect(page.locator('html')).toHaveClass(/storybook-passflow-(light|dark|brand)/);
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => !(animation instanceof CSSTransition) || animation.playState !== 'running'),
  );
  return storyRoot;
};

const auditStory = async (page: Page) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await new AxeBuilder({ page }).include('#storybook-root').analyze();
    } catch (error) {
      const isTransientStorybookReload =
        error instanceof Error &&
        (error.message.includes('Axe is already running') || error.message.includes('Execution context was destroyed'));
      if (!isTransientStorybookReload || attempt === 4) throw error;
      await expect(page.locator('#storybook-root')).toBeVisible();
    }
  }
  throw new Error('Unable to audit the Storybook state');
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

test.describe('LoginScreen SSO catalog', () => {
  for (const name of stories) {
    test(`LoginScreen · ${name} · renders without browser errors and passes the accessibility audit`, async ({ page }) => {
      const runtimeErrors: string[] = [];
      page.on('pageerror', (error) => runtimeErrors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') runtimeErrors.push(message.text());
      });

      await openStory(page, name);
      const accessibility = await auditStory(page);

      expect(runtimeErrors, `${name} emitted browser errors`).toEqual([]);
      expect(
        accessibility.violations,
        `${name} has accessibility violations:\n${accessibility.violations
          .map((violation) => `${violation.id}: ${violation.help}`)
          .join('\n')}`,
      ).toEqual([]);
    });
  }
});

test.describe('LoginScreen SSO entry (REQ-2, REQ-7)', () => {
  for (const name of [
    'SsoEntry',
    'SsoEntryWithProvider',
    'SsoEntryWithProviders',
    'SsoEntryWithProviderGrid',
    'SsoEntryPasskeyOnly',
    'SsoEntryDarkTheme',
  ] as const) {
    test(`LoginScreen · ${name} · shows the entry with its label, ready to press`, async ({ page }) => {
      await openStory(page, name);

      await expect(entry(page)).toBeVisible();
      await expect(entry(page)).toBeEnabled();
      await expect(entry(page)).toHaveText(entryLabel);
    });
  }

  test('LoginScreen · SsoEntryWithProvider · puts the entry under the social button', async ({ page }) => {
    await openStory(page, 'SsoEntryWithProvider');

    await expectBelow(entry(page), page.getByRole('button').filter({ hasText: /google/i }));
  });

  test('LoginScreen · SsoEntryPasskeyOnly · puts the entry under the passkey button', async ({ page }) => {
    await openStory(page, 'SsoEntryPasskeyOnly');

    await expectBelow(entry(page), button(page, 'Sign In with a Passkey'));
  });

  test('LoginScreen · SsoEntryBusy · locks the entry while the form is busy', async ({ page }) => {
    await openStory(page, 'SsoEntryBusy');

    await expect(entry(page)).toBeVisible();
    await expect(entry(page)).toBeDisabled();
  });

  test("LoginScreen · SsoEntryCustomLabel · shows the caller's label instead of the default", async ({ page }) => {
    await openStory(page, 'SsoEntryCustomLabel');

    await expect(button(page, 'Continue with your company account')).toBeVisible();
    await expect(entry(page)).toHaveCount(0);
  });

  test('LoginScreen · SsoEntryDarkTheme · renders in the dark theme', async ({ page }) => {
    await openStory(page, 'SsoEntryDarkTheme');

    await expect(page.locator('html')).toHaveClass(/storybook-passflow-dark/);
  });
});

test.describe('LoginScreen SSO email step (REQ-3, REQ-8)', () => {
  test('LoginScreen · SsoEmail · shows the title, the subtitle, the field and both actions', async ({ page }) => {
    await openStory(page, 'SsoEmail');

    await expect(page.getByRole('heading', { name: emailTitle, exact: true })).toBeVisible();
    await expect(page.getByText(emailSubtitle, { exact: true })).toBeVisible();
    await expect(emailField(page)).toBeEnabled();
    await expect(button(page, continueLabel)).toBeVisible();
    await expect(button(page, backToSignIn)).toBeEnabled();
  });

  test('LoginScreen · SsoEmail · keeps Continue disabled while empty and enables it once an address is typed', async ({
    page,
  }) => {
    await openStory(page, 'SsoEmail');

    await emailField(page).fill('');
    await expect(button(page, continueLabel)).toBeDisabled();

    await emailField(page).fill('ada@acme.example');
    await expect(button(page, continueLabel)).toBeEnabled();
  });

  test('LoginScreen · SsoEmailResolving · locks the field and the way back', async ({ page }) => {
    await openStory(page, 'SsoEmailResolving');

    await expect(emailField(page)).toBeDisabled();
    await expect(button(page, backToSignIn)).toBeDisabled();
    await expect(page.getByRole('button', { disabled: false })).toHaveCount(0);
  });

  test('LoginScreen · SsoEmailError · announces the message and ties it to the field', async ({ page }) => {
    await openStory(page, 'SsoEmailError');

    await expect(page.getByRole('alert')).toHaveText(emailInvalid);
    await expect(emailField(page)).toHaveAccessibleDescription(emailInvalid);
    await expect(emailField(page)).toBeEnabled();
    await expect(button(page, backToSignIn)).toBeEnabled();
  });

  test('LoginScreen · SsoEmailLongError · wraps the longest message inside a 320 px wide page', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await openStory(page, 'SsoEmailLongError');

    const alert = page.getByRole('alert');
    await expect(alert).toHaveText(ambiguous);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const box = await boxOf(alert);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  });

  test('LoginScreen · SsoEmailDarkTheme · renders the step in the dark theme', async ({ page }) => {
    await openStory(page, 'SsoEmailDarkTheme');

    await expect(page.locator('html')).toHaveClass(/storybook-passflow-dark/);
    await expect(emailField(page)).toBeVisible();
  });
});

test.describe('LoginScreen SSO picker (REQ-5, REQ-8)', () => {
  test('LoginScreen · SsoPicker · shows one button per connection and the way back', async ({ page }) => {
    await openStory(page, 'SsoPicker');

    await expect(page.getByRole('heading', { name: pickerTitle, exact: true })).toBeVisible();
    const list = connectionList(page);
    await expect(list).toHaveAccessibleName(/\S/);
    await expect(list.getByRole('button')).toHaveCount(2);
    await expect(list.getByRole('button', { name: 'Acme Okta', exact: true })).toBeEnabled();
    await expect(list.getByRole('button', { name: 'Acme Entra ID', exact: true })).toBeEnabled();
    await expect(button(page, useDifferentEmail)).toBeEnabled();
  });

  test('LoginScreen · SsoPickerMany · fits five connections in a 320 px wide page', async ({ page }) => {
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

  test('LoginScreen · SsoPickerStarting · locks every connection and the way back', async ({ page }) => {
    await openStory(page, 'SsoPickerStarting');

    await expect(button(page, 'Acme Okta')).toBeDisabled();
    await expect(button(page, 'Acme Entra ID')).toBeDisabled();
    await expect(button(page, useDifferentEmail)).toBeDisabled();
    await expect(page.getByRole('button', { disabled: false })).toHaveCount(0);
  });

  test('LoginScreen · SsoPickerError · announces the message and leaves the connections pressable', async ({ page }) => {
    await openStory(page, 'SsoPickerError');

    await expect(page.getByRole('alert')).toHaveText(ssoFailed);
    await expect(button(page, 'Acme Okta')).toBeEnabled();
    await expect(button(page, 'Acme Entra ID')).toBeEnabled();
    await expect(button(page, useDifferentEmail)).toBeEnabled();
  });

  test('LoginScreen · SsoPickerDarkTheme · renders the picker in the dark theme', async ({ page }) => {
    await openStory(page, 'SsoPickerDarkTheme');

    await expect(page.locator('html')).toHaveClass(/storybook-passflow-dark/);
    await expect(connectionList(page).getByRole('button')).toHaveCount(2);
  });
});

test.describe('LoginScreen SSO not available (REQ-6)', () => {
  test('LoginScreen · SsoNotAvailable · shows the message and both ways back', async ({ page }) => {
    await openStory(page, 'SsoNotAvailable');

    await expect(page.getByRole('alert')).toContainText(notAvailable);
    await expect(button(page, useDifferentEmail)).toBeEnabled();
    await expect(button(page, backToSignIn)).toBeEnabled();
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });
});
