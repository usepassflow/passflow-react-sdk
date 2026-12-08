import type { Page, Route } from '@playwright/test';

let markers = 0;

/**
 * Resolves once every request the page has sent so far has reached the test's routes and `request` listeners. The
 * page sends one more request of its own and this waits for its answer: the routes see requests in the order the page
 * sends them, so the ones sent before it have been seen. Assert after it that a request was not sent.
 *
 * Pass `api`, any URL on the API's origin, when the requests checked go to another origin: the marker then goes there
 * as a JSON POST, so it waits behind the same CORS preflight as theirs.
 */
export async function waitForRequestsSoFar(page: Page, api?: string): Promise<void> {
  markers += 1;
  const pageOrigin = new URL(page.url()).origin;
  const marker = `${api ? new URL(api).origin : pageOrigin}/__requests-so-far/${markers}`;
  const answer = (route: Route) =>
    route.fulfill({
      status: 204,
      headers: {
        'access-control-allow-origin': pageOrigin,
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'POST',
      },
    });
  await page.route(marker, answer);
  await page.evaluate(
    (url) =>
      fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then(() => undefined),
    marker,
  );
  await page.unroute(marker, answer);
}
