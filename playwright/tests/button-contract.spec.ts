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
