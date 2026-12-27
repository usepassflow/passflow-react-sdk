import type { Page, Request } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, setupPasswordless, successUrl } from './passwordless-approval.helpers';
import appSettings from './responses/app-settings-default.json';

// The in-app step-up dialog in token-exchange (BFF) mode: /step-up?bff=1 (see src/dev-step-up.tsx). The page holds no
// tokens, so the step-up runs on the hosted sign-in: the dialog asks first, and Continue sends the browser to the
// Passflow server's /oidc/authorize with the challenge's level and age. The navigation is intercepted, never followed.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const appId = 'step-up-app';
const redirectCopy = "Confirm it's you on the sign-in page";
const setupCopy = 'This service is not set up correctly. Contact its administrator.';

/** An app API's RFC 9470 answer: level 2, with a freshness limit, and no factor list. */
const stepUp = (maxAge?: number) => ({
  status: 403,
  json: { error: 'upgrade_required', acr_values: '2', ...(maxAge === undefined ? {} : { max_age: maxAge }) },
  headers: {
    'WWW-Authenticate': `Bearer error="insufficient_user_authentication", acr_values="2"${
      maxAge === undefined ? '' : `, max_age=${maxAge}`
    }`,
  },
});

const protectedSettled = (page: Page) => page.evaluate(() => document.documentElement.dataset.protectedResult ?? '');
const dialog = (page: Page) => page.getByTestId('upgrade-dialog');
const continueButton = (page: Page) => dialog(page).getByTestId('upgrade-dialog-continue');
const cancelButton = (page: Page) => dialog(page).getByTestId('upgrade-dialog-cancel');

/**
 * The BFF page with its app's settings: `pkce` is about the app's own sign-in form, so the hosted step-up works with it
 * on or off; a `confidential` app cannot start one. Records every request the step-up must not make.
 */
const bffStepUp = async (
  page: Page,
  options: { pkce: boolean; confidential?: boolean; maxAge?: number; landing?: string },
) => {
  await setupPasswordless(page, { pkce: options.pkce });
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: {
        ...appSettings,
        active: true,
        pkce_enabled: options.pkce,
        public_client: !options.confidential,
        force_passwordless_login: false,
        defaults: { redirect: successUrl },
      },
    }),
  );
  const authorize: Request[] = [];
  await page.route('**/oidc/authorize**', (route) => {
    authorize.push(route.request());
    return route.fulfill({ contentType: 'text/html', body: '<h1>Hosted sign-in</h1>' });
  });
  let calls = 0;
  await page.route('**/api/protected', async (route) => {
    calls += 1;
    await route.fulfill(stepUp(options.maxAge));
  });
  const forbidden: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/auth/refresh' || path.startsWith('/auth/upgrade') || path === '/v2/user/2fa/methods') {
      forbidden.push(path);
    }
  });
  const search = new URLSearchParams({ bff: '1' });
  if (options.landing !== undefined) search.set('landing', options.landing);
  await page.goto(`${appOrigin}/step-up?${search}`);
  await expect(page.getByRole('button', { name: 'Load protected' })).toBeVisible();
  return { authorize, forbidden, calls: () => calls };
};

const loadProtected = (page: Page) => page.getByRole('button', { name: 'Load protected' }).click();

/** The dialog's redirect state: it asks before it leaves, offers no factor and no approval link. */
const expectRedirectState = async (page: Page) => {
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByText(redirectCopy, { exact: true })).toBeVisible();
  await expect(continueButton(page)).toBeEnabled();
  await expect(cancelButton(page)).toBeEnabled();
  await expect(dialog(page).locator('[data-testid^="upgrade-dialog-factor-"]')).toHaveCount(0);
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toHaveCount(0);
  await expect(dialog(page).getByRole('link')).toHaveCount(0);
};

test('REQ-1 Continue goes to the hosted sign-in with acr_values=2, max_age and the default landing', async ({ page }) => {
  const app = await bffStepUp(page, { pkce: true, maxAge: 300 });
  await loadProtected(page);
  await expectRedirectState(page);

  const leaving = page.waitForRequest((request) => new URL(request.url()).pathname === '/oidc/authorize');
  await continueButton(page).click();
  const authorize = new URL((await leaving).url());

  expect(authorize.searchParams.get('acr_values')).toBe('2');
  expect(authorize.searchParams.get('max_age')).toBe('300');
  expect(authorize.searchParams.get('redirect_uri')).toBe(`${appOrigin}/`);
  expect(authorize.searchParams.get('client_id')).toBe(appId);
  expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
  await expect(page.getByRole('heading', { name: 'Hosted sign-in' })).toBeVisible();
  // The landing brings the user back to the page that was challenged.
  expect(await page.evaluate(() => window.sessionStorage.getItem('passflow_return_to'))).toBe('/step-up?bff=1');
  expect(app.authorize).toHaveLength(1);
  expect(app.forbidden).toEqual([]);
  expect(app.calls()).toBe(1);
});

test('REQ-1 a challenge without max_age sends no max_age', async ({ page }) => {
  await bffStepUp(page, { pkce: true });
  await loadProtected(page);
  await expectRedirectState(page);

  const leaving = page.waitForRequest((request) => new URL(request.url()).pathname === '/oidc/authorize');
  await continueButton(page).click();
  const authorize = new URL((await leaving).url());

  expect(authorize.searchParams.get('acr_values')).toBe('2');
  expect(authorize.searchParams.has('max_age')).toBe(false);
});

test('REQ-1 the step-up comes back to the landing the app gave', async ({ page }) => {
  const landing = `${appOrigin}/app/`;
  const app = await bffStepUp(page, { pkce: true, maxAge: 600, landing });
  await loadProtected(page);
  await expectRedirectState(page);

  const leaving = page.waitForRequest((request) => new URL(request.url()).pathname === '/oidc/authorize');
  await continueButton(page).click();
  const authorize = new URL((await leaving).url());

  expect(authorize.searchParams.get('redirect_uri')).toBe(landing);
  expect(authorize.searchParams.get('acr_values')).toBe('2');
  expect(authorize.searchParams.get('max_age')).toBe('600');
  expect(app.forbidden).toEqual([]);
});

test('REQ-1 an app with PKCE off steps up on the hosted sign-in too, with a code challenge', async ({ page }) => {
  const app = await bffStepUp(page, { pkce: false, maxAge: 300 });
  await loadProtected(page);
  await expectRedirectState(page);

  const leaving = page.waitForRequest((request) => new URL(request.url()).pathname === '/oidc/authorize');
  await continueButton(page).click();
  const authorize = new URL((await leaving).url());

  expect(authorize.searchParams.get('acr_values')).toBe('2');
  expect(authorize.searchParams.get('max_age')).toBe('300');
  expect(authorize.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
  expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
  await expect(page.getByRole('heading', { name: 'Hosted sign-in' })).toBeVisible();
  expect(app.authorize).toHaveLength(1);
  expect(app.forbidden).toEqual([]);
  expect(app.calls()).toBe(1);
});

test('REQ-2 a confidential app stays on the page and says the app is not set up', async ({ page }) => {
  const app = await bffStepUp(page, { pkce: true, confidential: true, maxAge: 300 });
  await loadProtected(page);
  await expectRedirectState(page);

  await continueButton(page).click();

  await expect(dialog(page).getByText(setupCopy, { exact: true })).toBeVisible();
  await expect(dialog(page).getByText('Verification is unavailable', { exact: true })).toBeVisible();
  await expect(continueButton(page)).toHaveCount(0);
  await expect(page).toHaveURL((url) => url.pathname === '/step-up');
  expect(app.authorize).toEqual([]);

  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => protectedSettled(page)).toBe('403');
  await expect(page).toHaveURL((url) => url.pathname === '/step-up');
  expect(app.authorize).toEqual([]);
  expect(app.forbidden).toEqual([]);
  expect(app.calls()).toBe(1);
});

test('REQ-1 Cancel ends the step-up on the page, with no navigation', async ({ page }) => {
  const app = await bffStepUp(page, { pkce: true, maxAge: 300 });
  await loadProtected(page);
  await expectRedirectState(page);

  await cancelButton(page).click();

  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => protectedSettled(page)).toBe('403');
  await expect(page).toHaveURL((url) => url.pathname === '/step-up');
  expect(app.authorize).toEqual([]);
  expect(app.forbidden).toEqual([]);
  expect(app.calls()).toBe(1);
});
