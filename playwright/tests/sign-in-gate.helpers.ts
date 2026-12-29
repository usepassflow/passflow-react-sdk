import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, tokens } from './email-verification.helpers';
import { corsHeaders, installEnrollmentBoundary, onState } from './enrollment-contract.helpers';
import { signedTokens } from './hosted-landing.helpers';
import { fillCredentials, setupPasswordless } from './passwordless-approval.helpers';
import { mockRoute } from './push-runtime.helpers';
import appSettings from './responses/app-settings-default.json';

export { appOrigin, tokens };
export const api = 'http://localhost:5432';
export const gateAppId = 'test_app_id';
/** Where the provider keeps the page a signed-out user asked for. */
export const askedPageKey = 'passflow_return_to';

/** The demo app of src/dev-gate.tsx at every address but the hosted login's, in a provider with `props`. */
export const useGateApp = (page: Page, props: Record<string, unknown> = {}) =>
  page.context().addInitScript((given) => {
    if (window.location.pathname.startsWith('/cookie-login')) return;
    window.demoPath = '/gate';
    window.demoGate = given;
  }, props);

/** Gives that app the pages and the links of a router. */
export const useAppRouter = (page: Page, router: 'react-router' | 'tanstack') =>
  page.context().addInitScript((name) => {
    window.demoRouter = name;
  }, router);

/** The server of an app with a password, email links and Google. */
export const mockGateServer = async (page: Page, settings: Record<string, unknown> = {}) => {
  await setupPasswordless(page);
  await page.route(
    (url) => url.pathname === '/app/settings',
    (route) =>
      route.fulfill({
        json: {
          ...appSettings,
          active: true,
          pkce_enabled: true,
          public_client: true,
          registration_allowed: true,
          auth_strategies: [
            ...appSettings.auth_strategies,
            { strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' }, type: 'internal' },
            { type: 'fim', strategy: { fim_type: 'google' } },
          ],
          defaults: { redirect: `${appOrigin}/from-settings` },
          ...settings,
        },
      }),
  );
  await page.route('**/auth/login', (route) => route.fulfill({ json: tokens() }));
  await page.route('**/auth/logout', (route) => route.fulfill({ json: { status: 'ok' } }));
};

/** A password that owes an authenticator code. Call it after `mockGateServer`. */
export const oweSecondFactor = async (page: Page) => {
  await installEnrollmentBoundary(page);
  await onState(page, (route) =>
    route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', device_trust_available: false } }),
  );
  await mockRoute(page, '/auth/2fa/verify', 'POST', () => ({ headers: corsHeaders, json: tokens() }));
};

/** Stores a session before the page loads. It stays gone once the page removed it. */
export const signedIn = (page: Page, stored: Record<string, string> = {}) =>
  page.context().addInitScript(
    (values: Record<string, string>) => {
      if (window.location.origin !== values.origin || localStorage.getItem('seeded')) return;
      localStorage.setItem('seeded', '1');
      for (const key of ['access', 'refresh', 'id_token']) localStorage.setItem(key, values[key] ?? '');
    },
    {
      origin: appOrigin,
      access: signedTokens(undefined, [gateAppId]).access_token,
      refresh: signedTokens(undefined, [gateAppId]).refresh_token,
      id_token: signedTokens(undefined, [gateAppId], 'mailbox@example.com').id_token as string,
      ...stored,
    },
  );

export const signInForm = (page: Page) => page.getByRole('button', { name: 'Sign In', exact: true });
export const app = (page: Page) => page.getByRole('button', { name: 'Load protected' });
export const loginButton = (page: Page) => page.getByRole('button', { name: /mailbox@example\.com|Sign out/ });

export const signInWithPassword = async (page: Page) => {
  await fillCredentials(page);
  await signInForm(page).click();
};

export const expectAppAt = async (page: Page, address: string) => {
  await expect(app(page)).toBeVisible();
  await expect(page).toHaveURL(appOrigin + address);
  await expect(page.locator('.passflow-window-cover')).toHaveCount(0);
};

export const askedPage = (page: Page) => page.evaluate((key) => sessionStorage.getItem(key), askedPageKey);

/** Counts the loads of the page. */
export const countLoads = (page: Page) => {
  let loads = 0;
  page.on('load', () => {
    loads += 1;
  });
  return () => loads;
};

/** Moves as an app router does: it tells nobody. */
export const appRouterMoves = (page: Page, to: string) => page.evaluate((path) => history.pushState(null, '', path), to);
