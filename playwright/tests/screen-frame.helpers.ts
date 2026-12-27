import type { Locator, Page } from '@playwright/test';
import { expect } from '../fixture';
import { SIGNED_IN } from './hosted-landing.helpers';

const surfaceWidth = 384;

export async function boundsOf(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error('expected the element to be drawn');
  return bounds;
}

/** The screen has the page frame: the logo and the title over one centred card, and the branding line. */
export async function expectFramed(page: Page, card: Locator, title: string) {
  await expect.soft(page.getByRole('main')).toHaveCount(1);
  // The Passflow mark is decorative, so it has no name to find it by.
  await expect.soft(page.locator('.passflow-form-main-container img')).toBeVisible();
  await expect.soft(page.getByText('Powered by Passflow', { exact: true })).toBeVisible();

  const { x, y, width } = await boundsOf(card);
  expect.soft(width, 'card width').toBeLessThanOrEqual(surfaceWidth);
  const pageWidth = await page.evaluate(() => document.documentElement.clientWidth);
  expect.soft(Math.abs(x + width / 2 - pageWidth / 2), 'distance of the card from the centre').toBeLessThanOrEqual(1);

  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText([title]);
  const headingBounds = await boundsOf(heading);
  expect(y, 'top of the card').toBeGreaterThanOrEqual(headingBounds.y + headingBounds.height);
}

/** The demo's signed-in page has the page frame, with the app's own button inside the card. */
export async function expectSignedInCard(page: Page, button: Locator) {
  const card = page.locator('.passflow-form-container').filter({ has: button });
  await expect(card).toHaveCount(1);
  await expectFramed(page, card, SIGNED_IN);
}
