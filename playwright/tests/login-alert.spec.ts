import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

const openStory = async (page: Page, id: string) => {
  await page.goto(`${storybookUrl}/iframe.html?id=components-loginalert--${id}&viewMode=story`);
  await waitForStoryRendered(page);
  const storyRoot = page.locator('#storybook-root');
  await expect(storyRoot).toBeVisible();
  await expect(storyRoot).not.toBeEmpty();
};

test('LoginAlert · every tone is announced and looks as its kind', async ({ page }) => {
  await openStory(page, 'all-alerts');

  await test.step('Info is a neutral note announced as a status, not an alert', async () => {
    const info = page.getByRole('region', { name: 'Info', exact: true });
    const note = info.getByRole('status');
    await expect.soft(note).toHaveText(
      'You must change your password before you can sign in. Reset your password to continue.',
    );
    await expect.soft(note).toHaveClass(/passflow-login-screen-note/);
    await expect.soft(info.getByRole('alert')).toHaveCount(0);
  });

  await test.step('Info is styled by the login screen stylesheet', async () => {
    const note = page.getByRole('region', { name: 'Info', exact: true }).getByRole('status');
    await expect.soft(note).toBeVisible();

    const style = await note.evaluate((element) => {
      const computed = getComputedStyle(element);
      return { background: computed.backgroundColor, textAlign: computed.textAlign, padding: computed.paddingTop };
    });
    expect.soft(style.background).not.toBe('rgba(0, 0, 0, 0)');
    expect.soft(style.textAlign).toBe('center');
    expect.soft(style.padding).not.toBe('0px');
  });

  await test.step('ErrorTone is announced as an alert with its warning icon', async () => {
    const error = page.getByRole('region', { name: 'ErrorTone', exact: true });
    const alert = error.getByRole('alert');
    await expect.soft(alert).toHaveText("We couldn't send the reset instructions. Try again later.");
    await expect.soft(alert).toHaveClass(/passflow-form-error/);
    await expect.soft(alert.locator('.icon-warning')).toHaveCount(1);
    await expect.soft(error.getByRole('status')).toHaveCount(0);
  });
});
