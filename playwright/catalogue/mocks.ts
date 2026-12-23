import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { successUrl, type tokens } from '../tests/email-verification.helpers';
import { signedTokens } from '../tests/hosted-landing.helpers';
import { pickServed, SERVED_BASE } from './entry';

/** Response-only fields the server computes (server web/api/app_settings.go). Never in config.app. */
export type Derived = Partial<
  Record<
    | 'defaults'
    | 'connections'
    | 'push'
    | 'google'
    | 'bot_mode'
    | 'anti_bot'
    | 'attack_protection'
    | 'public_client'
    | 'login_app_theme',
    unknown
  >
>;

/**
 * The one owner of /app/settings. Call it last in mocks(): Playwright tries the newest matching route first, so a
 * helper's own /app/settings route registered before it never answers. Of config.app it serves only the fields the
 * server passes through; documentation fields (two_factor_settings, cli_settings, …) are never served.
 */
export async function serveApp(page: Page, app: Record<string, unknown> = {}, derived: Derived = {}): Promise<void> {
  await page.route(
    (url) => url.pathname === '/app/settings',
    (route) =>
      route.fulfill({ json: { ...SERVED_BASE, defaults: { redirect: successUrl }, ...pickServed(app), ...derived } }),
  );
  await page.route(`${successUrl}**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Authentication complete</h1>' }),
  );
}

/** The end of a sign-in on a `pkce_enabled: true` app: signed in, and no token in the URL. */
export async function expectSignedInPkce(page: Page, answer: ReturnType<typeof tokens>): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Authentication complete' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('access'))).toBe(answer.access_token);
  expect(decodeURIComponent(page.url())).not.toContain(answer.access_token);
}

/** What the page asked the server when it started a federated sign-in. */
export type FederatedStart = { method: string; appId: string; state: string; redirectUrl: string };

export type FederatedStartOptions = {
  /** The start path, e.g. '/auth/federated/start/google' or '/auth/federated/start/conn_<connection-id>'. */
  path: string;
  /** The provider's name on the simulated page. */
  provider: string;
  /** The server's login_web_app.default.redirect, used when the start names no redirect_url. */
  defaultRedirect: string;
  /** What the callback hands the app in the fragment; the state is added. Default: tokens signed for the started app. */
  answer?: (start: FederatedStart) => Record<string, string>;
};

const escapeAttribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

/**
 * A federated start: a GET navigation the page makes when the provider button is clicked. It is recorded, and a
 * simulated provider page answers it, whose "Continue" link is the callback the server would send the browser to. A
 * 302 would not do: Playwright does not route a redirected request. Returns a new record on every call.
 */
export async function federatedStart(page: Page, options: FederatedStartOptions): Promise<FederatedStart[]> {
  const { path, provider, defaultRedirect, answer = (start) => signedTokens(undefined, [start.appId]) } = options;
  const starts: FederatedStart[] = [];
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const query = new URL(route.request().url()).searchParams;
      const start: FederatedStart = {
        method: route.request().method(),
        appId: query.get('appId') ?? '',
        state: query.get('state') ?? '',
        redirectUrl: query.get('redirect_url') ?? '',
      };
      starts.push(start);
      const fragment = new URLSearchParams({ ...answer(start), ...(start.state ? { state: start.state } : {}) });
      const callback = `${start.redirectUrl || defaultRedirect}#${fragment}`;
      await route.fulfill({
        contentType: 'text/html',
        body: `<h1>${provider} sign-in (simulated)</h1><a href="${escapeAttribute(callback)}">Continue</a>`,
      });
    },
  );
  return starts;
}
