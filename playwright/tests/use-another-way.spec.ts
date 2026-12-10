import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { jwt } from './email-verification.helpers';
import { appOrigin, setupPasswordless } from './passwordless-approval.helpers';
import { openStoryIn, storybookUrl, type Theme } from './second-factor-screens.helpers';
import { waitForStoryRendered } from './storybook.helpers';

// "Use another way" is one control: the step-up dialog and the sign-in second-factor screens draw the same link-style
// button after the same sentence.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const themes = ['light', 'dark'] as const;
const themeGlobal = { light: 'Light', dark: 'Dark' } as const;
const prompt = "Can't use this method?";
const signInStory = 'components-loginscreen-two-factor-passkey--idle';
const dialogStory = (name: string) => `components-upgradedialog--${name}`;
const control = (scope: Page | Locator) => scope.getByRole('button', { name: 'Use another way', exact: true });

/**
 * Opens a dialog story in a theme. The dialog is drawn outside the story root, so it is the dialog that is waited for;
 * a story file can ignore the theme in the address, so the theme is then set through the preview channel.
 */
const openDialog = async (page: Page, name: string, theme: Theme) => {
  const globals = `theme:${themeGlobal[theme]};a11y.manual:!true`;
  await page.goto(`${storybookUrl}/iframe.html?id=${dialogStory(name)}&viewMode=story&globals=${globals}`);
  await waitForStoryRendered(page);
  const html = page.locator('html');
  const themeClass = `storybook-passflow-${theme}`;
  if (!(await html.evaluate((element, name) => element.classList.contains(name), themeClass))) {
    await page.evaluate(
      (value) =>
        (
          window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (event: string, payload: unknown) => void } }
        ).__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { theme: value } }),
      themeGlobal[theme],
    );
    await waitForStoryRendered(page);
  }
  await expect(html).toHaveClass(new RegExp(`\\b${themeClass}\\b`));
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
};

/** What makes the control look the way it does at rest: its element, its classes and the colours and type it resolves to. */
const drawing = (button: Locator) =>
  button.evaluate((element) => {
    // At rest: a story's own interactions can leave the keyboard focus on the control, which draws its focus state.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const style = getComputedStyle(element);
    return {
      tag: element.tagName,
      type: element.getAttribute('type'),
      classes: [...element.classList].sort(),
      color: style.color,
      backgroundColor: style.backgroundColor,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      textDecorationLine: style.textDecorationLine,
    };
  });

/** The sentence and the control are one line of text: the sentence first, then the control. */
const expectPromptBefore = async (button: Locator) => {
  const line = button.locator('xpath=..');
  await expect(line).toHaveText(/^Can't use this method\?\s*Use another way$/);
  await expect(line).toBeVisible();
};

const shot = async (page: Page, name: string) => {
  const dir = process.env.ONE_COMPONENT_SHOTS_DIR;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `use-another-way-${name}.png`), fullPage: true });
};

for (const theme of themes) {
  test(`${theme} · the dialog and the sign-in screen draw the same "Use another way"`, async ({ page }) => {
    const root = await openStoryIn(page, signInStory, theme, theme);
    const onScreen = control(root);
    await expect(onScreen).toHaveCount(1);
    await expect(onScreen).toBeVisible();
    await expectPromptBefore(onScreen);
    const screenDrawing = await drawing(onScreen);
    await shot(page, `sign-in-${theme}`);

    const dialog = await openDialog(page, 'challenge', theme);
    const inDialog = control(dialog);
    await expect(inDialog).toHaveCount(1);
    await expect(inDialog).toBeVisible();
    await expectPromptBefore(inDialog);
    await shot(page, `dialog-${theme}`);

    expect(screenDrawing.tag).toBe('BUTTON');
    expect(screenDrawing.classes.length).toBeGreaterThan(0);
    expect(await drawing(inDialog)).toEqual(screenDrawing);
  });

  test(`${theme} · the dialog's control is closed until the other methods are shown`, async ({ page }) => {
    const closed = await openDialog(page, 'challenge', theme);
    await expect(control(closed)).toHaveAttribute('data-testid', 'upgrade-dialog-alternatives');
    await expect(control(closed)).toHaveAttribute('aria-expanded', 'false');
    await expect(closed.getByRole('button', { name: /^Passkey\b/ })).toHaveCount(0);
    await expect(closed.getByRole('button', { name: /^Recovery code\b/ })).toHaveCount(0);
    const closedDrawing = await drawing(control(closed));

    const open = await openDialog(page, 'challenge-alternatives', theme);
    await expect(control(open)).toHaveAttribute('data-testid', 'upgrade-dialog-alternatives');
    await expect(control(open)).toHaveAttribute('aria-expanded', 'true');
    await expect(open.getByRole('button', { name: /^Passkey\b/ })).toBeVisible();
    await expect(open.getByRole('button', { name: /^Recovery code\b/ })).toBeVisible();
    await expectPromptBefore(control(open));
    expect(await drawing(control(open))).toEqual(closedDrawing);
    await shot(page, `dialog-open-${theme}`);
  });

  test(`${theme} · a single verification method leaves no "Use another way"`, async ({ page }) => {
    const dialog = await openDialog(page, 'challenge-single-factor', theme);

    await expect(dialog.getByRole('button', { name: /use another way/i })).toHaveCount(0);
    await expect(dialog.getByTestId('upgrade-dialog-alternatives')).toHaveCount(0);
    await expect(dialog.getByText(prompt)).toHaveCount(0);
  });
}

test('the control is not a second copy: each place has exactly one element named "Use another way"', async ({ page }) => {
  const root = await openStoryIn(page, signInStory, 'light', 'light');
  await expect(root.getByText('Use another way', { exact: true })).toHaveCount(1);

  const dialog = await openDialog(page, 'challenge', 'light');
  await expect(dialog.getByText('Use another way', { exact: true })).toHaveCount(1);
  await expect(dialog.getByTestId('upgrade-dialog-alternatives')).toHaveCount(1);
});

test('a click in a live step-up dialog opens the other verification methods', async ({ page }) => {
  const appId = 'step-up-app';
  await setupPasswordless(page, { pkce: false });
  await page.addInitScript(
    ({ access, refresh }) => {
      localStorage.setItem('access', access);
      localStorage.setItem('refresh', refresh);
    },
    {
      access: jwt({ type: 'access', aud: [appId], scopes: ['openid'] }),
      refresh: jwt({ type: 'refresh', aud: [appId] }),
    },
  );
  await page.route('**/api/protected', (route) =>
    route.fulfill({
      status: 403,
      json: { error: 'upgrade_required', acr_values: '2', available_factors: ['totp', 'email_otp'], totp_digits: 6 },
    }),
  );
  await page.goto(`${appOrigin}/step-up`);
  await page.getByRole('button', { name: 'Load protected', exact: true }).click();
  const dialog = page.getByTestId('upgrade-dialog');
  await expect(dialog).toBeVisible();
  const emailCode = dialog.getByRole('button', { name: /^Email code\b/ });
  const toggle = control(dialog);

  await expect(toggle).toHaveAttribute('data-testid', 'upgrade-dialog-alternatives');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expectPromptBefore(toggle);
  await expect(emailCode).toHaveCount(0);

  await toggle.click();

  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(emailCode).toBeVisible();
  await expect(dialog).toBeVisible();
});
