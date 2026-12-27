import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';
import { viteTemplateCss } from './vite-template.helpers';

test.use({ viewport: { width: 1500, height: 900 } });

const openStory = async (page: Page, story: string, theme = 'Light') => {
  const url = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
  const globals = `theme:${theme};a11y.manual:!true`;
  await page.goto(`${url}/iframe.html?id=components-windowcover--${story}&viewMode=story&globals=${globals}`);
  await waitForStoryRendered(page);
  await page.addStyleTag({ content: viteTemplateCss('#storybook-root') });
};

/** The element drawn at the middle of `selector`, if it is that element or in it. */
const isOnTop = (page: Page, selector: string) =>
  page.evaluate((target) => {
    const element = document.querySelector(target);
    if (!element) return false;
    const { x, y, width, height } = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  }, selector);

for (const theme of ['Light', 'Dark']) {
  test(`the cover fills the window over a narrow root: ${theme}`, async ({ page }) => {
    await openStory(page, 'sign-in-screen', theme);

    const cover = page.locator('.passflow-window-cover');
    expect(await page.locator('#storybook-root').evaluate((root) => root.getBoundingClientRect().width)).toBe(1126);
    expect(await cover.boundingBox()).toEqual({ x: 0, y: 0, width: 1500, height: 900 });
    expect(await isOnTop(page, '.passflow-window-cover')).toBe(true);
    await expect(cover).toHaveCSS('text-align', 'start');
    const audit = await new AxeBuilder({ page }).include('.passflow-window-cover').analyze();
    expect(audit.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
}

test('the country list opens inside the cover', async ({ page }) => {
  await openStory(page, 'sign-in-screen');
  await page.getByRole('button', { name: /current/ }).click();
  await expect(page.locator('.passflow-country-search-wrapper')).toBeVisible();
  expect(await isOnTop(page, '.passflow-country-search-wrapper')).toBe(true);
});

test('a dialog opens above the cover', async ({ page }) => {
  await openStory(page, 'under-dialog');
  await expect(page.getByRole('dialog', { name: 'Extra verification required' })).toBeVisible();
  expect(await isOnTop(page, '.passflow-dialog-content')).toBe(true);
});

test("the dialog's title keeps the dialog's colour over the app's own headings", async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openStory(page, 'under-dialog');
  const dialog = page.getByRole('dialog', { name: 'Extra verification required' });
  const colour = await dialog.evaluate((element) => getComputedStyle(element).color);
  await expect(dialog.getByRole('heading', { name: 'Extra verification required' })).toHaveCSS('color', colour);
});

test('a screen taller than the window scrolls inside the cover', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 260 });
  await openStory(page, 'sign-in-screen');
  await page.getByRole('link', { name: 'Sign Up' }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('link', { name: 'Sign Up' })).toBeInViewport();
});
