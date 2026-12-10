import type { Locator } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

const states = [
  ['Primary', 'primary', 'Verify', false],
  ['PrimaryDisabled', 'primary-disabled', 'Verify', true],
  ['Secondary', 'secondary', 'Use another way', false],
  ['Outlined', 'outlined', 'Use another way', false],
  ['Warning', 'warning', 'Delete account', false],
  ['Clean', 'clean', 'Cancel', false],
  ['CleanAriaDisabled', 'clean-aria-disabled', 'Resend code', true],
  ['Link', 'link', 'Use recovery code', false],
  ['LinkDisabled', 'link-disabled', 'Use recovery code', true],
  ['Dark', 'dark', 'Continue', false],
  ['Provider', 'provider', 'Continue with Google', false],
  ['PrimaryLoading', 'primary-loading', 'Signing in…', true],
  ['DarkLoading', 'dark-loading', 'Sign In with a Passkey', true],
  ['Small', 'small', '+', false],
  ['Medium', 'medium', 'Save', false],
  ['Option', 'option', 'Authenticator app', false],
  ['OptionMultiline', 'option-multiline', 'Authenticator app Enter the code from your authenticator app', false],
  ['OptionPressed', 'option-pressed', 'Recovery code Enter one of your single-use recovery codes', false],
  ['OptionUnpressed', 'option-unpressed', 'Passkey Confirm with your device', false],
  ['OptionDisabled', 'option-disabled', 'SMS code Enter the code we texted you', true],
  ['OptionPressedDisabled', 'option-pressed-disabled', 'Authenticator app Enter the code from your authenticator app', true],
  ['OptionDescribed', 'option-described', 'Passkey Confirm with your device', false],
] as const;

test('REQ-19 Button · every variant exposes its advertised accessible state', async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--all-buttons&viewMode=story');
  await waitForStoryRendered(page);

  for (const [name, id, label, disabled] of states) {
    await test.step(name, async () => {
      const button = page.getByRole('region', { name, exact: true }).getByRole('button', { name: label, exact: true });
      await expect.soft(button).toBeVisible();
      if (disabled) await expect.soft(button).toBeDisabled();
      else await expect.soft(button).toBeEnabled();

      if (id === 'clean-aria-disabled') {
        await expect.soft(button).toHaveAttribute('aria-disabled', 'true');
        await button.focus();
        await expect.soft(button).toBeFocused();
      }
      if (id === 'option-pressed' || id === 'option-pressed-disabled') {
        await expect.soft(button).toHaveAttribute('aria-pressed', 'true');
      }
      if (id === 'primary-loading' || id === 'dark-loading') {
        await expect.soft(button).toHaveAttribute('aria-busy', 'true');
        await expect.soft(button).toHaveAttribute('aria-disabled', 'true');
        await expect.soft(button).not.toHaveAttribute('disabled');
        await expect.soft(button.locator('.passflow-button__spinner')).toBeVisible();
        await button.focus();
        await expect.soft(button).toBeFocused();
      }
      if (id === 'option-unpressed') await expect.soft(button).toHaveAttribute('aria-pressed', 'false');
    });
  }
});

test('a disabled link is visibly fainter than an enabled one on the dark theme', async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--link-disabled-dark&viewMode=story');
  await waitForStoryRendered(page);

  const enabled = page.getByRole('button', { disabled: false });
  const disabled = page.getByRole('button', { disabled: true });
  await expect(enabled).toHaveCount(1);
  await expect(disabled).toHaveCount(1);

  const opacity = (locator: typeof enabled) => locator.evaluate((element) => Number(getComputedStyle(element).opacity));
  expect(await opacity(enabled)).toBe(1);
  expect(await opacity(disabled)).toBeLessThanOrEqual(0.6);
  // Both keep the link colour: the disabled one is the same link, dimmed.
  const colour = (locator: typeof enabled) => locator.evaluate((element) => getComputedStyle(element).color);
  expect(await colour(disabled)).toBe(await colour(enabled));
});

/** The WCAG contrast ratio of two computed `rgb(…)` colours. */
const contrast = (a: string, b: string): number => {
  const luminance = (colour: string) => {
    const [r = 0, g = 0, bl = 0] = (colour.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((c) => {
      const v = Number(c) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

const colours = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return { fill: style.backgroundColor, label: style.color };
  });

test('a disabled primary button keeps a readable label on the dark theme, on a fill unlike the enabled one', async ({
  page,
}) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--primary-disabled-dark&viewMode=story');
  await waitForStoryRendered(page);
  await page.locator('html.storybook-passflow-dark').waitFor({ state: 'attached' });

  const disabled = await colours(page.getByRole('button', { name: 'Verify' }));
  const enabled = await colours(page.getByRole('button', { name: 'Continue' }));
  expect(contrast(disabled.label, disabled.fill)).toBeGreaterThanOrEqual(4.5);
  expect(disabled.fill).not.toBe(enabled.fill);
});

test('a disabled primary button on the light theme keeps its grey fill and white label', async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--primary-disabled&viewMode=story');
  await waitForStoryRendered(page);

  expect(await colours(page.getByRole('button', { name: 'Verify' }))).toEqual({
    fill: 'rgb(191, 191, 191)',
    label: 'rgb(255, 255, 255)',
  });
});

test("the step-up dialog's disabled Verify reads on the dark theme", async ({ page }) => {
  await page.goto(
    'http://localhost:6107/iframe.html?id=components-upgradedialog--challenge&viewMode=story&globals=theme:Dark',
  );
  await page.locator('html.storybook-passflow-dark').waitFor({ state: 'attached' });
  const verify = page.getByRole('dialog').getByRole('button', { name: 'Verify', exact: true });
  await expect(verify).toBeDisabled();

  const { fill, label } = await colours(verify);
  expect(contrast(label, fill)).toBeGreaterThanOrEqual(4.5);
});
