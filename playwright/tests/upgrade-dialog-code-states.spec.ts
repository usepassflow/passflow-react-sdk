import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { storybookUrl, type Theme } from './second-factor-screens.helpers';
import { waitForStoryRendered } from './storybook.helpers';

// REQ-4, REQ-5, REQ-6, REQ-7, REQ-8
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

type CodeStory = { id: string; note?: string; busy?: boolean; refusal?: string; picker?: boolean };
const sent = 'Code sent to j***@e***.com';
const stories: readonly CodeStory[] = [
  { id: 'challenge-code-sent', note: sent },
  { id: 'challenge-code-sent-no-address', note: 'Code sent' },
  { id: 'challenge-code-sending', note: sent, busy: true },
  { id: 'challenge-code-requesting', busy: true },
  { id: 'challenge-new-code-sent', note: 'New code sent to j***@e***.com' },
  { id: 'challenge-new-code-sent-no-address', note: 'New code sent' },
  { id: 'challenge-code-still-on-its-way', note: 'Your code is still on its way' },
  { id: 'challenge-resend-refused', note: sent, refusal: 'Too many attempts. Try again in 5 minutes.' },
  { id: 'challenge-code-no-note' },
  { id: 'challenge-code-factors', note: sent, picker: true },
];

const themeGlobal = { light: 'Light', dark: 'Dark' } as const;

async function openDialogStory(page: Page, id: string, theme: Theme) {
  const globals = `theme:${themeGlobal[theme]};a11y.manual:!true`;
  await page.goto(`${storybookUrl}/iframe.html?id=components-upgradedialog--${id}&viewMode=story&globals=${globals}`);
  await waitForStoryRendered(page);

  const themeClass = `storybook-passflow-${theme}`;
  const html = page.locator('html');
  await expect(html).toHaveClass(/\bstorybook-passflow-(light|dark|brand)\b/);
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

  // The modal renders outside #storybook-root, so wait for the dialog itself.
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectCodeNote(dialog: Locator, expected: string | undefined) {
  const note = dialog.getByTestId('upgrade-dialog-code-note');
  if (expected === undefined) {
    await expect(note).toBeEmpty();
    return;
  }
  await expect(note).toBeVisible();
  await expect(note).toHaveRole('status');
  await expect(note).toHaveText(expected);
  // Count the laid-out lines, not DOM nodes or characters. Range rects also catch clipped wrapping.
  await expect
    .poll(() =>
      note.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size;
      }),
    )
    .toBe(1);
  const field = await dialog.getByTestId('upgrade-dialog-code').boundingBox();
  const noteBox = await note.boundingBox();
  expect(field).not.toBeNull();
  expect(noteBox!.y).toBeGreaterThanOrEqual(field!.y + field!.height - 1);
}

for (const story of stories) {
  for (const theme of ['light', 'dark'] as const) {
    test(`UpgradeDialog · ${story.id} · shows the expected code state in ${theme}`, async ({ page }) => {
      const dialog = await openDialogStory(page, story.id, theme);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete));
      await page.waitForFunction(() =>
        document
          .getAnimations()
          .every((animation) => !(animation instanceof CSSTransition) || animation.playState !== 'running'),
      );

      await expectCodeNote(dialog, story.note);
      const resend = dialog.getByTestId('upgrade-dialog-resend');
      await expect(resend).toBeVisible();
      await expect(resend).toHaveText(story.busy ? 'Sending…' : 'Send a new code');
      if (story.busy) {
        await expect(resend).toHaveAttribute('aria-disabled', 'true');
      } else {
        await expect(resend).toBeEnabled();
      }
      await expect(dialog.getByTestId('upgrade-dialog-submit')).toBeDisabled();
      if (story.refusal) await expect(dialog.getByText(story.refusal, { exact: true })).toBeVisible();
      if (story.picker) {
        for (const label of ['Email code', 'Text message code', 'Authenticator app', 'Recovery code']) {
          await expect(dialog.getByRole('button', { name: new RegExp(`^${label}\\b`) })).toBeVisible();
        }
      }

      // The code boxes redraw when they lose focus, and the dialog then takes focus itself: blur until nothing has it.
      await expect(async () => {
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await expect(page.locator(':focus')).toHaveCount(0, { timeout: 200 });
      }).toPass({ timeout: 5_000 });
      await page.mouse.move(0, 0);
      await expect(page).toHaveScreenshot(`${story.id}-${theme}.png`, {
        animations: 'disabled',
        maxDiffPixelRatio: 0.01,
        fullPage: true,
        timeout: 20_000,
      });

      await page.setViewportSize({ width: 320, height: 900 });
      await expectCodeNote(dialog, story.note);
    });
  }
}
