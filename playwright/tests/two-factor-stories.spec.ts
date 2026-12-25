import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const emailHint = 'Signing in as h***@example.com';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const openStory = async (page: Page, id: string) => {
  // Storybook's own audit stays off: two audits cannot run on one page at once.
  await page.goto(`${storybookUrl}/iframe.html?id=${id}&viewMode=story&globals=a11y.manual:!true`);
  await waitForStoryRendered(page);
  await expect(page.locator('#storybook-root')).not.toBeEmpty();
};

const top = async (page: Page, text: string | RegExp) => {
  const box = await page.getByText(text, { exact: true }).boundingBox();
  expect(box).not.toBeNull();
  return box?.y ?? 0;
};

test.describe('second-factor layout', () => {
  test('the account is a line of the heading, and the trust switch sits above the card, which holds only the code', async ({
    page,
  }) => {
    await openStory(page, 'components-loginscreen-two-factor-account--totp-account-hint');
    await expect(page.locator('.passflow-form-header').getByText(emailHint, { exact: true })).toBeVisible();
    const card = page.locator('.passflow-form-container');
    await expect(card.getByRole('textbox', { name: 'Verification code' })).toBeVisible();
    await expect(card.getByRole('switch')).toHaveCount(0);

    const cardBox = await card.boundingBox();
    const trustBox = await page.getByText('Trust this device', { exact: true }).boundingBox();
    expect(await top(page, emailHint)).toBeLessThan(trustBox?.y ?? 0);
    expect((trustBox?.y ?? 0) + (trustBox?.height ?? 0)).toBeLessThanOrEqual(cardBox?.y ?? 0);
  });

  test('a passkey step with an error is one column: equal boxes and equal gaps', async ({ page }) => {
    await openStory(page, 'components-loginscreen-two-factor-passkey--not-used');
    const boxes = await page.evaluate(() =>
      [
        '.passflow-form-main-container',
        '.passflow-switch-wrapper',
        '[role=alert]',
        '.passflow-button-passkey',
        '.passflow-form-actions',
      ].map((selector) => {
        const { top, bottom, left, width } = document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
        return { top, bottom, left, width };
      }),
    );
    expect(boxes[2]?.width).toBeGreaterThan(0);
    expect(boxes[2]?.width).toBe(boxes[3]?.width);
    expect(boxes[2]?.left).toBe(boxes[3]?.left);
    const gaps = boxes.slice(1).map((box, index) => Math.round(box.top - (boxes[index]?.bottom ?? 0)));
    expect(new Set(gaps).size).toBe(1);
  });

  test('the method list is a list of buttons with no card, and Back is a link under it', async ({ page }) => {
    await openStory(page, 'components-loginscreen-two-factor-methods--switch-failed');
    await expect(page.locator('.passflow-form-container')).toHaveCount(0);
    const list = page.getByRole('list', { name: 'Other ways to sign in' });
    await expect(list.getByRole('button')).toHaveText(['Passkey', 'Recovery code']);
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveClass(/passflow-button--link/);

    const alertBox = await page.getByRole('alert').boundingBox();
    const listBox = await list.boundingBox();
    const backBox = await page.getByRole('button', { name: 'Back', exact: true }).boundingBox();
    expect((alertBox?.y ?? 0) + (alertBox?.height ?? 0)).toBeLessThanOrEqual(listBox?.y ?? 0);
    expect((listBox?.y ?? 0) + (listBox?.height ?? 0)).toBeLessThanOrEqual(backBox?.y ?? 0);
  });
});

test.describe('LoginAlert', () => {
  test('a banner error is an alert in a box of its own', async ({ page }) => {
    await openStory(page, 'components-loginalert--error-banner');
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText("The passkey wasn't used. Try again or use another way.");
    await expect(alert).toHaveClass(/passflow-form-error--banner/);
    await expect(alert.locator('.icon-warning')).toHaveCount(1);

    const style = await alert.evaluate((element) => {
      const computed = getComputedStyle(element);
      const icon = element.querySelector('.icon-warning') ?? element;
      const text = element.querySelector('.passflow-form-error-text') ?? element;
      return {
        background: computed.backgroundColor,
        border: computed.borderTopWidth,
        padding: computed.paddingTop,
        icon: `${getComputedStyle(icon).backgroundColor} ${getComputedStyle(icon).filter}`,
        text: `${getComputedStyle(text).color} none`,
      };
    });
    expect(style.icon).toBe(style.text);
    expect(style.background).not.toBe('rgba(0, 0, 0, 0)');
    expect(style.border).toBe('1px');
    expect(style.padding).not.toBe('0px');
  });

  test('an inline error has no box', async ({ page }) => {
    await openStory(page, 'components-loginalert--error-tone');
    const background = await page.getByRole('alert').evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(background).toBe('rgba(0, 0, 0, 0)');
  });
});

const factorStories = [
  ['Passkey', 'Idle', 'idle', 'passkey'],
  ['Passkey', 'Prompting', 'prompting', 'passkey'],
  ['Passkey', 'Verifying', 'verifying', 'passkey'],
  ['Passkey', 'NotUsed', 'not-used', 'passkey'],
  ['Passkey', 'Rejected', 'rejected', 'passkey'],
  ['Passkey', 'Locked', 'locked', 'passkey'],
  ['Passkey', 'NoTrustDevice', 'no-trust-device', 'passkey'],
  ['Passkey', 'DarkTheme', 'dark-theme', 'passkey'],
  ['Passkey', 'NotUsedDarkTheme', 'not-used-dark-theme', 'passkey'],
  ['Methods', 'TwoOptions', 'two-options', 'methods'],
  ['Methods', 'OneOption', 'one-option', 'methods'],
  ['Methods', 'Switching', 'switching', 'methods'],
  ['Methods', 'SwitchFailed', 'switch-failed', 'methods'],
  ['Methods', 'DarkTheme', 'dark-theme', 'methods'],
  ['Account', 'RecoveryAccountHint', 'recovery-account-hint', 'code'],
  ['Account', 'SwitchRefused', 'switch-refused', 'code'],
  ['Sent-Code', 'EmailCodeSent', 'email-code-sent', 'sent-code'],
  ['Sent-Code', 'TextCodeSent', 'text-code-sent', 'sent-code'],
  ['Sent-Code', 'EightDigitCode', 'eight-digit-code', 'sent-code'],
  ['Sent-Code', 'FourDigitCode', 'four-digit-code', 'sent-code'],
  ['Sent-Code', 'WrongCode', 'wrong-code', 'sent-code'],
  ['Sent-Code', 'CodeExpired', 'code-expired', 'sent-code'],
  ['Sent-Code', 'TextQuotaReached', 'text-quota-reached', 'sent-code'],
  ['Sent-Code', 'SendLimitReached', 'send-limit-reached', 'sent-code'],
  ['Sent-Code', 'SendLimitLongWait', 'send-limit-long-wait', 'sent-code'],
  ['Sent-Code', 'Verifying', 'verifying', 'sent-code'],
  ['Sent-Code', 'MethodsAfterTextQuota', 'methods-after-text-quota', 'methods'],
  ['Sent-Code', 'FirstCodeRefused', 'first-code-refused', 'refused'],
  ['Sent-Code', 'DarkTheme', 'dark-theme', 'sent-code'],
  ['Sent-Code', 'TextQuotaDarkTheme', 'text-quota-dark-theme', 'sent-code'],
] as const;

for (const [component, story, slug, screenId] of factorStories) {
  test(`Two Factor ${component} · ${story} · renders without axe violations`, async ({ page }) => {
    const id = `components-loginscreen-two-factor-${component.toLowerCase()}--${slug}`;
    // Storybook's own audit stays off: two audits cannot run on one page at once.
    await page.goto(`${storybookUrl}/iframe.html?id=${id}&viewMode=story&globals=a11y.manual:!true`);
    await waitForStoryRendered(page);
    await expect(page.getByTestId(`two-factor-${screenId}`)).toBeVisible();

    const audit = await new AxeBuilder({ page }).include('#storybook-root').analyze();
    expect(audit.passes.length, 'the audit must evaluate the story').toBeGreaterThan(0);
    expect(audit.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
}
