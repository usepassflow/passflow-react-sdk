import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { contrast, drawn } from './colour.helpers';
import { waitForStoryRendered } from './storybook.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const storybook = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

const offer = 'You can log in through your company.';
const offerBeforeCode = `${offer} To get a code or a link instead, press that button again.`;
const refusal = 'To use this email address, log in through your company.';
const mailbox = 'ada@acme.example';

const openStory = async (page: Page, name: string) => {
  const id = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  // Storybook's own audit stays off: it would run during the test's checks, and two audits cannot run on one page at once.
  await page.goto(`${storybook}/iframe.html?id=components-loginscreen--${id}&viewMode=story&globals=a11y.manual:!true`);
  await waitForStoryRendered(page);
  await expect(page.locator('#storybook-root')).not.toBeEmpty();
};

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const company = (page: Page) => button(page, 'Log in through your company');
const email = (page: Page) => page.getByRole('textbox', { name: 'Email', exact: true });
const password = (page: Page) => page.locator('input[type="password"]');
/** The offer is announced as a status, an error as an alert. */
const announced = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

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
// login-screen.spec.ts, which walks the whole LoginScreen catalog.
test.describe('the offer of a company login', () => {
  for (const [name, theme] of [
    ['CompanyLoginOffered', 'light'],
    ['CompanyLoginDarkTheme', 'dark'],
  ] as const) {
    test(`${name}: the text, the button under it, then the other ways, on the ${theme} theme`, async ({ page }) => {
      await openStory(page, name);
      await expect(page.locator('html')).toHaveClass(new RegExp(`storybook-passflow-${theme}`));
      await expect(announced(page, offerBeforeCode)).toHaveText(offerBeforeCode);
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(company(page)).toBeEnabled();
      await expectBelow(company(page), announced(page, offerBeforeCode));
      await expectBelow(button(page, 'Sign In'), company(page));
      await expectBelow(button(page, 'Sign In with email code'), button(page, 'Sign In'));
      const { surface, label } = await drawn(company(page));
      expect(contrast(label, surface)).toBeGreaterThanOrEqual(4.5);
    });
  }

  test('CompanyLoginAfterError: the button under the error, without the text', async ({ page }) => {
    await openStory(page, 'CompanyLoginAfterError');
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(page.getByText(offer)).toHaveCount(0);
    await expectBelow(company(page), page.getByRole('alert'));
    await expect(password(page)).toBeEnabled();
  });

  test('CompanyLoginRefused: the refusal, the button, and the other ways stay', async ({ page }) => {
    await openStory(page, 'CompanyLoginRefused');
    await expect(page.getByRole('alert')).toHaveText(refusal);
    await expectBelow(company(page), page.getByRole('alert'));
    await expect(button(page, 'Sign Up with a Passkey')).toBeEnabled();
  });

  test('CompanyLoginRefusedNoButton: the refusal alone', async ({ page }) => {
    await openStory(page, 'CompanyLoginRefusedNoButton');
    await expect(page.getByRole('alert')).toHaveText(refusal);
    await expect(company(page)).toHaveCount(0);
  });

  test('CompanyLoginStarting: the button shows progress, and the rest is locked', async ({ page }) => {
    await openStory(page, 'CompanyLoginStarting');
    await expect(company(page)).toHaveAttribute('aria-busy', 'true');
    await expect(announced(page, 'Signing in…')).toHaveCount(1);
    for (const control of [
      email(page),
      password(page),
      button(page, 'Sign In'),
      button(page, 'Sign In with email code'),
      page.getByRole('button', { name: /google/i }),
    ]) {
      await expect(control).toBeDisabled();
    }
  });

  test('CompanyLoginPasskeyOnly: above the passkey button', async ({ page }) => {
    await openStory(page, 'CompanyLoginPasskeyOnly');
    await expect(announced(page, offer)).toHaveText(offer);
    await expectBelow(company(page), announced(page, offer));
    await expectBelow(button(page, 'Sign In with a Passkey'), company(page));
  });

  test('CompanyLoginPasskeyEmail: above the email field', async ({ page }) => {
    await openStory(page, 'CompanyLoginPasskeyEmail');
    await expect(page.getByRole('alert').filter({ hasText: refusal })).toBeVisible();
    await expect(company(page)).toBeEnabled();
    await expectBelow(email(page), company(page));
  });

  test('CompanyLoginProvidersOnly: above the providers', async ({ page }) => {
    await openStory(page, 'CompanyLoginProvidersOnly');
    await expect(announced(page, offer)).toHaveText(offer);
    await expectBelow(company(page), announced(page, offer));
    await expectBelow(page.getByRole('button', { name: /google/i }), company(page));
  });

  test('a form that opens with the button puts the focus on it', async ({ page }) => {
    await openStory(page, 'CompanyLoginRefused');
    await expect(company(page)).toBeFocused();
  });

  for (const name of ['CompanyLoginOffered', 'CompanyLoginRefused', 'CompanyLoginPasskeyOnly', 'CompanyLoginProvidersOnly']) {
    test(`${name}: nothing is cut on a narrow page`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 900 });
      await openStory(page, name);
      const box = await boxOf(company(page));
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      const label = company(page).getByText('Log in through your company', { exact: true });
      expect(await label.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    });
  }
});

test.describe('"Sign In" with an email address and no password', () => {
  test('waits for a whole address, then asks and shows the offer', async ({ page }) => {
    await openStory(page, 'EmailWithoutPassword');
    await expect(button(page, 'Sign In')).toBeDisabled();
    await email(page).fill('ada@');
    await expect(button(page, 'Sign In')).toBeDisabled();
    await email(page).fill(mailbox);
    await expect(company(page)).toHaveCount(0);
    await button(page, 'Sign In').click();

    await expect(page.getByText('Password is required', { exact: true })).toBeVisible();
    await expect(announced(page, offer)).toHaveText(offer);
    await expect(company(page)).toBeEnabled();
  });

  test('works with the keyboard alone, and the focus stays on the pressed button', async ({ page }) => {
    await openStory(page, 'EmailWithoutPassword');
    await email(page).focus();
    await page.keyboard.type(mailbox);
    await page.keyboard.press('Enter');
    await expect(company(page)).toBeVisible();
    // The missing password takes the focus, as on every form with an empty field.
    await expect(password(page)).toBeFocused();

    for (let presses = 0; presses < 3; presses += 1) {
      await page.keyboard.press('Tab');
      if (await company(page).evaluate((element) => element === document.activeElement)) break;
    }
    await expect(company(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(company(page)).toHaveAttribute('aria-busy', 'true');
    await expect(company(page)).toBeFocused();
    await expect(email(page)).toBeDisabled();
  });

  test('a new address takes the offer away, and a password does not', async ({ page }) => {
    await openStory(page, 'EmailWithoutPassword');
    await email(page).fill(mailbox);
    await email(page).press('Enter');
    await expect(company(page)).toBeVisible();

    await password(page).fill('a-Long-passw0rd!');
    await expect(company(page)).toBeVisible();
    await expect(button(page, 'Sign In')).toBeEnabled();

    await email(page).fill('ada@other.example');
    await expect(company(page)).toHaveCount(0);
    await expect(page.getByText(offer)).toHaveCount(0);
  });

  test('stays locked on a form that does not ask', async ({ page }) => {
    await openStory(page, 'EmailAndPassword');
    await email(page).fill(mailbox);
    await expect(button(page, 'Sign In')).toBeDisabled();
  });
});
