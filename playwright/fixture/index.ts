import path from 'node:path';
import { test as base, type Page } from '@playwright/test';

// Absolute: a relative path would resolve against the directory the tests are started from.
const responses = path.join(__dirname, '../tests/responses');

/** What every page of a test has before its own mocks. */
export async function preparePage(page: Page): Promise<void> {
  // We have a few cases where we need our app to know it's running in Playwright.
  // This is inspired by Cypress that auto-injects window.Cypress.
  await page.addInitScript(() => {
    (window as Window & { Playwright?: boolean }).Playwright = true;
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });

  // add all mock tests
  await page.route('**/settings/password', async (route) => {
    await route.fulfill({
      json: {
        restrict_min_password_length: true,
        min_password_length: 8,
        reject_compromised: true,
        enforce_password_strength: 'average',
        require_lowercase: true,
        require_uppercase: true,
        require_number: true,
        require_symbol: true,
      },
    });
  });
  // By pathname: the glob `**/settings` also matches /app/settings.
  await page.route(
    (url) => url.pathname === '/settings',
    async (route) => {
      await route.fulfill({ path: path.join(responses, 'passflow-settings.json') });
    },
  );
  await page.route(
    (url) => url.pathname === '/app/settings',
    async (route) => {
      await route.fulfill({ path: path.join(responses, 'app-settings.json') });
    },
  );
}

export const test = base.extend({
  page: async ({ page }, use) => {
    await preparePage(page);
    await use(page);
  },
});
export { expect } from '@playwright/test';
