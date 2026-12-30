import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { contrast, drawn } from './colour.helpers';
import { waitForStoryRendered } from './storybook.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const storybook = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

const longName = 'Acme Corporation International Holdings Contractors and Partners Directory';
const startFailed = "We couldn't start the sign-in. Try again.";
const emailTaken =
  'An account with this email address exists, but it is not connected to this sign-in. Sign in as you did before, or ask your administrator to connect it.';
const notFound = 'This sign-in page was not found. Check the link, or ask your administrator for a new one.';

const openStory = async (page: Page, name: string) => {
  const id = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  // Storybook's own audit stays off: it would run during the test's checks, and two audits cannot run on one page at once.
  await page.goto(`${storybook}/iframe.html?id=components-loginscreen--${id}&viewMode=story&globals=a11y.manual:!true`);
  await waitForStoryRendered(page);
  await expect(page.locator('#storybook-root')).not.toBeEmpty();
};

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** The connection under "Or continue with". */
const beside = (page: Page) => button(page, 'Acme');
/** The connection where no such line stands above it. */
const alone = (page: Page) => button(page, 'Continue with Acme');
const divider = (page: Page) => page.getByText(/^or continue with$/i);
const google = (page: Page) => page.getByRole('button', { name: /google/i });

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('expected the element to have a box');
  return box;
};
const expectBelow = async (lower: Locator, upper: Locator) => {
  const [lowerBox, upperBox] = [await boxOf(lower), await boxOf(upper)];
  expect(lowerBox.y).toBeGreaterThanOrEqual(upperBox.y + upperBox.height);
};
/** The colours of "Sign In" when it can be pressed: over an empty form it is locked, and grey. */
const signInLook = async (page: Page) => {
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill('ada@acme.example');
  await page.locator('input[type="password"]').fill('a-Long-passw0rd!');
  await expect(button(page, 'Sign In')).toBeEnabled();
  await waitForStoryRendered(page);
  const { surface, label } = await drawn(button(page, 'Sign In'));
  return { surface, label };
};
const expectDark = (page: Page) => expect(page.locator('html')).toHaveClass(/storybook-passflow-dark/);
const expectNoTyping = async (page: Page) => {
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
};
/** The name is cut to one line with an ellipsis inside its button, which stays inside the page. */
const expectCut = async (page: Page, target: Locator, name: string) => {
  const box = await boxOf(target);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  const label = target.getByText(name, { exact: true });
  await expect(label).toHaveCSS('text-overflow', 'ellipsis');
  expect(await label.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
};

// Rendering without browser errors and the accessibility audit of every one of these stories are in
// login-screen.spec.ts, which walks the whole LoginScreen catalog.
test.describe('connections beside the other methods', () => {
  test('SsoEntry: a button with only the name, under "Or continue with"', async ({ page }) => {
    await openStory(page, 'SsoEntry');
    await expect(beside(page)).toBeEnabled();
    await expect(beside(page)).toHaveText('Acme');
    await expect(alone(page)).toHaveCount(0);
    await expectBelow(beside(page), divider(page));
  });

  test('SsoEntryNoDivider: with no line above it the button says "Continue with"', async ({ page }) => {
    await openStory(page, 'SsoEntryNoDivider');
    await expect(alone(page)).toBeEnabled();
    await expect(divider(page)).toHaveCount(0);
  });

  test('SsoEntryWithProvider: under the social button, and as pale', async ({ page }) => {
    await openStory(page, 'SsoEntryWithProvider');
    await expect(beside(page)).toBeEnabled();
    await expectBelow(beside(page), google(page));
    expect((await drawn(beside(page))).surface).toBe((await drawn(google(page))).surface);
    expect((await drawn(beside(page))).surface).not.toBe((await signInLook(page)).surface);
  });

  test('SsoEntryWithProviderGrid: every connection under the icons, and a long name is cut', async ({ page }) => {
    await openStory(page, 'SsoEntryWithProviderGrid');
    for (const name of ['Acme', 'Globex', longName]) {
      await expect(button(page, name)).toBeEnabled();
      await expectBelow(button(page, name), google(page));
    }
    await expectCut(page, button(page, longName), longName);
  });

  test('SsoEntryPasskeyOnly: under the passkey button', async ({ page }) => {
    await openStory(page, 'SsoEntryPasskeyOnly');
    await expect(beside(page)).toBeEnabled();
    await expectBelow(divider(page), button(page, 'Sign In with a Passkey'));
    await expectBelow(beside(page), divider(page));
  });

  test('SsoEntryBusy: locked while the form is busy', async ({ page }) => {
    await openStory(page, 'SsoEntryBusy');
    await expect(beside(page)).toBeVisible();
    await expect(beside(page)).toBeDisabled();
  });

  test('SsoEntryDarkTheme: the same button on the dark theme', async ({ page }) => {
    await openStory(page, 'SsoEntryDarkTheme');
    await expectDark(page);
    await expect(beside(page)).toBeEnabled();
  });
});

test.describe('SSO as the only way in', () => {
  test('Sso: the company, the app and one button with the look of "Sign In"', async ({ page }) => {
    await openStory(page, 'SsoEntry');
    const signIn = await signInLook(page);

    await openStory(page, 'Sso');
    await expect(page.getByRole('heading', { name: 'Acme', exact: true })).toBeVisible();
    await expect(page.getByText('Sign in to Documents', { exact: true })).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(1);
    await expect(alone(page)).toBeEnabled();
    await expectNoTyping(page);
    await alone(page).blur();
    await page.mouse.move(0, 0);
    await waitForStoryRendered(page);
    const { surface, label } = await drawn(alone(page));
    expect({ surface, label }).toEqual(signIn);
  });

  for (const name of ['SsoStarting', 'SsoStartingDarkTheme']) {
    test(`${name}: the button shows progress and ignores presses`, async ({ page }) => {
      await openStory(page, name);
      if (name.endsWith('DarkTheme')) await expectDark(page);
      await expect(alone(page)).toHaveAttribute('aria-busy', 'true');
      await expect(alone(page)).toBeDisabled();
    });
  }

  test('SsoFailed: the message is announced and the button works', async ({ page }) => {
    await openStory(page, 'SsoFailed');
    await expect(page.getByRole('alert')).toHaveText(startFailed);
    await expect(alone(page)).toBeEnabled();
  });

  test('SsoFailedLongMessage: the message wraps, as wide as the button, on a narrow page too', async ({ page }) => {
    for (const width of [715, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await openStory(page, 'SsoFailedLongMessage');
      await expect(page.getByRole('alert')).toHaveText(emailTaken);
      await expect(alone(page)).toBeEnabled();
      const [message, action] = [await boxOf(page.getByRole('alert')), await boxOf(alone(page))];
      expect(Math.abs(message.width - action.width)).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });

  test('SsoLongName: the name of the one button is cut', async ({ page }) => {
    await openStory(page, 'SsoLongName');
    await expect(page.getByRole('button')).toHaveCount(1);
    await expectCut(page, page.getByRole('button'), `Continue with ${longName}`);
  });

  test('SsoSeveral: a button for each, in order, and none stands out', async ({ page }) => {
    await openStory(page, 'SsoSeveral');
    const names = ['Acme', 'Globex', longName].map((name) => `Continue with ${name}`);
    await expect(page.getByRole('button')).toHaveText(names);
    const surfaces = [];
    for (const name of names) surfaces.push((await drawn(button(page, name))).surface);
    expect(new Set(surfaces).size).toBe(1);
    await expectCut(page, button(page, names[2]!), names[2]!);

    await openStory(page, 'SsoEntry');
    expect((await signInLook(page)).surface).not.toBe(surfaces[0]);
  });

  test('SsoSeveralStarting: one shows progress and all are locked', async ({ page }) => {
    await openStory(page, 'SsoSeveralStarting');
    await expect(button(page, `Continue with ${longName}`)).toHaveAttribute('aria-busy', 'true');
    for (const name of ['Acme', 'Globex', longName]) await expect(button(page, `Continue with ${name}`)).toBeDisabled();
  });

  test('SsoDarkTheme: the button reads on the dark theme', async ({ page }) => {
    await openStory(page, 'SsoDarkTheme');
    await expectDark(page);
    const { surface, label } = await drawn(alone(page));
    expect(contrast(label, surface)).toBeGreaterThanOrEqual(4.5);
  });

  test('SsoNotFound: what to do, and nothing to press', async ({ page }) => {
    await openStory(page, 'SsoNotFound');
    await expect(page.getByRole('heading', { name: 'Sign-in page not found', exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(notFound);
    await expect(page.getByRole('button')).toHaveCount(0);
    await expectNoTyping(page);
  });

  test('SsoSignedIn: the end on the page of the company', async ({ page }) => {
    await openStory(page, 'SsoSignedIn');
    await expect(page.getByRole('heading', { name: 'Acme', exact: true })).toBeVisible();
    await expect(page.getByText("You're signed in", { exact: true })).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
  });
});
