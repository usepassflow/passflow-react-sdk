import { CASTLE_REQUEST_TOKEN_HEADER_KEY } from '@passflow/core';
import type { Page, Route, TestInfo } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, setupEmailFlow, submitCredentials, successUrl, tokens } from './email-verification.helpers';
import { corsHeaders } from './enrollment-contract.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import appSettings from './responses/app-settings-default.json';

// Castle's browser agent comes from the npm package @castleio/castle-js, bundled into the demo as its own chunk. These
// tests load the real package in the browser: no module is stubbed. Every request to Castle's servers is answered
// with an empty 204, so nothing reaches the network, and the token must still reach the sign-in request.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const api = 'http://localhost:5432';
/** Playwright gives request headers in lower case. */
const castleHeader = CASTLE_REQUEST_TOKEN_HEADER_KEY.toLowerCase();
// Castle's configure() throws "missing or wrong publishableKey" unless the key is `pk_` and 32 more characters.
const publishableKey = `pk_${'T'.repeat(32)}`;

const preflight = (route: Route) =>
  route.fulfill({
    status: 204,
    headers: {
      ...corsHeaders,
      'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*',
    },
  });

/** The app's settings: email and password, and the attack protection given. */
const routeSettings = async (page: Page, attackProtection?: Record<string, unknown>) => {
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: {
        ...appSettings,
        pkce_enabled: false,
        defaults: { redirect: successUrl },
        ...(attackProtection ? { attack_protection: attackProtection } : {}),
      },
    }),
  );
};

/** Every sign-in POST, answered with tokens. */
const answerSignIns = async (page: Page) => {
  const signIns: Array<Record<string, string>> = [];
  await page.route(
    (url) => url.origin === api && url.pathname === '/auth/login',
    async (route) => {
      if (route.request().method() === 'OPTIONS') return preflight(route);
      signIns.push(route.request().headers());
      await route.fulfill({ json: tokens(), headers: corsHeaders });
    },
  );
  return signIns;
};

/** What the page did besides the test's own requests: Castle's requests, the chunk, workers and console errors. */
const watchPage = async (page: Page) => {
  const seen = {
    castleRequests: [] as string[],
    castleChunks: [] as string[],
    workers: [] as string[],
    consoleErrors: [] as string[],
    pageErrors: [] as string[],
  };
  await page.route(
    (url) => url.hostname === 'castle.io' || url.hostname.endsWith('.castle.io'),
    async (route) => {
      seen.castleRequests.push(`${route.request().method()} ${route.request().url()}`);
      await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': appOrigin } });
    },
  );
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin === appOrigin && /castle/i.test(url.pathname)) seen.castleChunks.push(url.pathname);
  });
  page.on('worker', (worker) => seen.workers.push(worker.url()));
  page.on('console', (message) => {
    if (message.type() === 'error') seen.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => seen.pageErrors.push(String(error)));
  return seen;
};

const record = (testInfo: TestInfo, seen: object) => {
  const body = JSON.stringify(seen, null, 2);
  console.log(`[castle] ${testInfo.title}\n${body}`);
  return testInfo.attach('castle-observations', { body, contentType: 'application/json' });
};

test.beforeEach(async ({ page }) => {
  await setupEmailFlow(page);
});

test('with Castle in the settings, the sign-in request carries a Castle request token from the real agent', async ({
  page,
}, testInfo) => {
  const seen = await watchPage(page);
  await routeSettings(page, { castle: { publishable_key: publishableKey } });
  const signIns = await answerSignIns(page);

  await submitCredentials(page, 'signin');

  await expect.poll(() => signIns.length).toBe(1);
  await expect(page.getByRole('heading', { name: 'Authentication complete' })).toBeVisible();
  const token = signIns[0]?.[castleHeader];
  await record(testInfo, { ...seen, token: token ? `${token.slice(0, 12)}… (${token.length} chars)` : null });
  expect(seen.castleChunks.length).toBeGreaterThan(0);
  expect(signIns[0]?.[castleHeader]).toEqual(expect.stringMatching(/\S/));
});

test('a publishable key Castle rejects leaves the token out, and the sign-in still goes through', async ({
  page,
}, testInfo) => {
  const seen = await watchPage(page);
  await routeSettings(page, { castle: { publishable_key: 'pk_test_wrong_shape' } });
  const signIns = await answerSignIns(page);

  await submitCredentials(page, 'signin');

  await expect.poll(() => signIns.length).toBe(1);
  await expect(page.getByRole('heading', { name: 'Authentication complete' })).toBeVisible();
  await record(testInfo, seen);
  expect(seen.castleChunks.length).toBeGreaterThan(0);
  expect(signIns[0]?.[castleHeader]).toBeUndefined();
});

test('without Castle in the settings, no Castle chunk loads and the sign-in request has no Castle token', async ({
  page,
}, testInfo) => {
  const seen = await watchPage(page);
  await routeSettings(page);
  const signIns = await answerSignIns(page);

  await submitCredentials(page, 'signin');

  await expect.poll(() => signIns.length).toBe(1);
  await expect(page.getByRole('heading', { name: 'Authentication complete' })).toBeVisible();
  await waitForRequestsSoFar(page);
  await record(testInfo, seen);
  expect(signIns[0]?.[castleHeader]).toBeUndefined();
  expect(seen.castleChunks).toEqual([]);
  expect(seen.castleRequests).toEqual([]);
});
