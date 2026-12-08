import type { Page, Route } from '@playwright/test';

let markers = 0;

/**
 * Resolves once every request the page has sent so far has reached the test's routes and `request` listeners. The
 * page sends one more request of its own and this waits for its answer: the routes see requests in the order the page
 * sends them, so the ones sent before it have been seen. Assert after it that a request was not sent.
 */
export async function waitForRequestsSoFar(page: Page): Promise<void> {
  markers += 1;
  const marker = `${new URL(page.url()).origin}/__requests-so-far/${markers}`;
  const answer = (route: Route) => route.fulfill({ status: 204 });
  await page.route(marker, answer);
  await page.evaluate((url) => fetch(url).then(() => undefined), marker);
  await page.unroute(marker, answer);
}
