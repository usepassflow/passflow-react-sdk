import type { Page } from '@playwright/test';
import { expect } from '../fixture';

/**
 * Compares the page with its recorded picture. No pixel may differ, and fonts and edges are drawn differently on each
 * platform, so any platform but the recorded one fails here, before a picture is compared or written.
 */
export const expectScreenshot = async (page: Page, name: string, options?: { fullPage?: boolean; timeout?: number }) => {
  expect(
    `${process.platform}-${process.arch}`,
    'Pictures match only Linux arm64. Run this test with `pnpm test:container`, which needs Docker.',
  ).toBe('linux-arm64');
  await expect(page).toHaveScreenshot(name, options);
};
