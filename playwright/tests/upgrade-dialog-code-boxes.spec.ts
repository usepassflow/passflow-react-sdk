import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { drawnLeft } from './edges.helpers';
import { storybookUrl, type Theme } from './second-factor-screens.helpers';
import { waitForStoryRendered } from './storybook.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

// The step-up dialog asks for a code the way sign-in does: one box per digit, a text field only for a recovery code.
const boxed = [
  { id: 'challenge', factor: 'authenticator app', digits: 6 },
  { id: 'challenge-eight-digit-authenticator', factor: 'eight-digit authenticator app', digits: 8 },
  { id: 'challenge-code-sent', factor: 'emailed code', digits: 6 },
  { id: 'challenge-code-sent-no-address', factor: 'texted code', digits: 6 },
  { id: 'challenge-code-sent-eight-digits', factor: 'eight-digit emailed code', digits: 8 },
  { id: 'challenge-code-sent-four-digits', factor: 'four-digit texted code', digits: 4 },
] as const;

const themes: readonly Theme[] = ['light', 'dark'];
const themeGlobal = { light: 'Light', dark: 'Dark' } as const;

/** The dialog is a portal outside `#storybook-root`, so the story is ready when the dialog shows in the theme. */
async function openDialogStory(page: Page, id: string, theme: Theme) {
  await page.goto(
    `${storybookUrl}/iframe.html?id=components-upgradedialog--${id}&viewMode=story&globals=theme:${themeGlobal[theme]};a11y.manual:!true`,
  );
  await waitForStoryRendered(page);
  await expect(page.locator('html')).toHaveClass(new RegExp(`\\bstorybook-passflow-${theme}\\b`));
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

for (const story of boxed) {
  for (const theme of themes) {
    test(`step-up dialog asks for the ${story.factor} in ${story.digits} boxes in ${theme}`, async ({ page }) => {
      const dialog = await openDialogStory(page, story.id, theme);

      await expect(dialog.locator('.passflow-field-otp')).toHaveCount(story.digits);
      const code = dialog.getByTestId('upgrade-dialog-code');
      await expect(code).toHaveAttribute('maxlength', String(story.digits));
      await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
      await expect(code).toHaveAttribute('inputmode', 'numeric');
      await expect(dialog.getByLabel('Verification code', { exact: true })).toBeVisible();
      const label = await dialog.getByText('Verification code', { exact: true }).boundingBox();
      const firstBox = await dialog.locator('.passflow-field-otp').first().boundingBox();
      expect(Math.abs((firstBox?.x ?? 0) - (label?.x ?? Number.NaN))).toBeLessThan(1);

      const typed = '1234567890'.slice(0, story.digits);
      const verify = dialog.getByRole('button', { name: 'Verify', exact: true });
      await code.pressSequentially(typed.slice(0, -1));
      await expect(verify).toBeDisabled();
      await code.pressSequentially(typed.slice(-1));
      await expect(code).toHaveValue(typed);
      await expect(verify).toBeEnabled();
    });
  }
}

for (const theme of themes) {
  test(`step-up dialog keeps the recovery code in a text field in ${theme}`, async ({ page }) => {
    const dialog = await openDialogStory(page, 'challenge-recovery-code-contract', theme);

    await expect(dialog.locator('.passflow-field-otp')).toHaveCount(0);
    const code = dialog.getByRole('textbox', { name: 'Verification code', exact: true });
    await expect(code).toHaveAttribute('data-testid', 'upgrade-dialog-code');
    await expect(code).toHaveAttribute('maxlength', '24');
    await code.pressSequentially('ABCD-EFGH-JKMN-PQRS');
    await expect(code).toHaveValue('ABCD-EFGH-JKMN-PQRS');
  });
}

for (const theme of themes) {
  test(`step-up dialog keeps an authenticator code of unknown length in a text field in ${theme}`, async ({ page }) => {
    const dialog = await openDialogStory(page, 'challenge-authenticator-length-unknown', theme);

    await expect(dialog.locator('.passflow-field-otp')).toHaveCount(0);
    const code = dialog.getByRole('textbox', { name: 'Verification code', exact: true });
    await expect(code).toHaveAttribute('data-testid', 'upgrade-dialog-code');
    await expect(code).toHaveAttribute('maxlength', '8');
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await code.pressSequentially('12345678');
    await expect(code).toHaveValue('12345678');
  });
}

test('a rejected code marks the boxes invalid and names the error', async ({ page }) => {
  const dialog = await openDialogStory(page, 'challenge-wrong-code', 'light');

  await expect(dialog.locator('.passflow-field-otp--error')).toHaveCount(6);
  const code = dialog.getByTestId('upgrade-dialog-code');
  await expect(code).toHaveAttribute('aria-invalid', 'true');
  await expect(code).toHaveAccessibleDescription(/Wrong code\. Try again\./);
});

for (const theme of themes) {
  test(`a rejected code's error starts at the left edge of the label and the boxes in ${theme}`, async ({ page }) => {
    const dialog = await openDialogStory(page, 'challenge-wrong-code', theme);

    const firstBox = await drawnLeft(dialog.locator('.passflow-field-otp').first());
    const label = await drawnLeft(dialog.getByText('Verification code', { exact: true }));
    const error = await drawnLeft(dialog.getByRole('alert'));
    expect(Math.abs(label - firstBox), 'label').toBeLessThanOrEqual(1);
    expect(Math.abs(error - firstBox), 'error').toBeLessThanOrEqual(1);
  });
}

test('the boxes are locked while the answer is in flight', async ({ page }) => {
  const dialog = await openDialogStory(page, 'challenge-submitting', 'light');

  await expect(dialog.locator('.passflow-field-otp--disabled')).toHaveCount(6);
  await expect(dialog.getByTestId('upgrade-dialog-code')).toBeDisabled();
});
