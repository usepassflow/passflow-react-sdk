import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

export const themes = ['Light', 'Dark'] as const;
export async function openPushStory(page: Page, id: string, theme: (typeof themes)[number], heading: string) {
  const url = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
  await page.goto(`${url}/iframe.html?id=${id}&viewMode=story&globals=theme:${theme};a11y.manual:!true`);
  await waitForStoryRendered(page);
  const root = page.locator('#storybook-root');
  await expect(root.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveClass(new RegExp(`\\bstorybook-passflow-${theme.toLowerCase()}\\b`));
  const audit = await auditStory(page);
  expect(audit.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  return root;
}
