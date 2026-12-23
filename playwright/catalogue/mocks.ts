import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { successUrl, type tokens } from '../tests/email-verification.helpers';
import { corsHeaders, factorChallenge, factorPaths, onFactorPost, onState } from '../tests/enrollment-contract.helpers';
import { signedTokens } from '../tests/hosted-landing.helpers';
import { expiresAt, info, MATCH_CODE, setupPasswordless } from '../tests/passwordless-approval.helpers';
import { challengePath, mockRoute, signed } from '../tests/push-runtime.helpers';
import { pickServed, SERVED_BASE } from './entry';

/** Response-only fields the server computes (server src/web/api/app_settings.go). Never in config.app. */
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
    (route) => route.fulfill({ json: { ...SERVED_BASE, defaults: { redirect: successUrl }, ...pickServed(app), ...derived } }),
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

/** The email lookup of an SSO sign-in finds `connections`. Returns the lookups sent. */
export async function enterpriseLookup(
  page: Page,
  connections: { connection_id: string; display_name: string; protocol: 'oidc' | 'saml' }[],
): Promise<unknown[]> {
  const lookups: unknown[] = [];
  await page.route(
    (url) => url.pathname === '/auth/enterprise/resolve',
    (route) => {
      lookups.push(route.request().postDataJSON());
      return route.fulfill({ json: { available: true, connections } });
    },
  );
  return lookups;
}

/** A sign-in by emailed or texted code. Returns the bodies that asked for the code and that sent it back. */
export async function codeSignIn(page: Page, answer: ReturnType<typeof tokens>) {
  const starts: unknown[] = [];
  const completes: unknown[] = [];
  await setupPasswordless(page, { magic: false });
  await page.route(
    (url) => url.pathname === '/auth/passwordless/start',
    (route) => {
      starts.push(route.request().postDataJSON());
      return route.fulfill({ json: { challenge_id: 'code-row', expires_at: expiresAt } });
    },
  );
  // The start names no address, so the server answers with the app's first one from redirect_urls.
  await page.route(
    (url) => url.pathname === '/auth/passwordless/complete',
    (route) => {
      completes.push(route.request().postDataJSON());
      return route.fulfill({ json: { ...answer, redirect_url: successUrl } });
    },
  );
  return { starts, completes };
}

/** One emailed link: the waiting page's next poll reads `approved`, and `pendingPolls` counts the polls before it. */
export type EmailedLink = { approved: boolean; pendingPolls: number };

/** The page that asks for a link and waits for its approval. Set `approved`, or use `linkApproval`, to let it in. */
export async function linkSignIn(page: Page, answer: ReturnType<typeof tokens>): Promise<EmailedLink> {
  const link: EmailedLink = { approved: false, pendingPolls: 0 };
  await setupPasswordless(page, { magic: true });
  await page.route(
    (url) => url.pathname === '/auth/passwordless/start',
    (route) => route.fulfill({ json: { challenge_id: 'approval-row', expires_at: expiresAt, match_code: MATCH_CODE } }),
  );
  await page.route(
    (url) => url.pathname === '/auth/passwordless/status',
    (route) => {
      if (link.approved) return route.fulfill({ json: { status: 'approved', code: 'approved-authz-code' } });
      link.pendingPolls += 1;
      return route.fulfill({ json: { status: 'pending' } });
    },
  );
  await page.route(
    (url) => url.pathname === '/auth/pkce_exchange',
    (route) => route.fulfill({ json: answer }),
  );
  return link;
}

/** The page the emailed link opens, in another tab or browser: approving there approves `link`. */
export async function linkApproval(page: Page, link: EmailedLink): Promise<void> {
  await setupPasswordless(page, { magic: true });
  await page.route(
    (url) => url.pathname === '/auth/passwordless/approval/info',
    (route) => route.fulfill({ json: info() }),
  );
  await page.route(
    (url) => url.pathname === '/auth/passwordless/approval/decide',
    (route) => {
      link.approved = true;
      return route.fulfill({ json: { state: 'approved' } });
    },
  );
}

/**
 * The second factor is an authenticator code, on an app with device trust off. The server always says whether the
 * sign-in may trust the device, and the SDK shows "Trust this device" when the answer leaves it out. Call it after the
 * boundary helper (installEnrollmentBoundary, factorBoundary).
 */
export async function totpWithoutDeviceTrust(page: Page): Promise<void> {
  const noTrust = { totp_digits: 6, device_trust_available: false };
  await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', ...noTrust } }));
  await onFactorPost(page, factorPaths.challenge, (route) =>
    route.fulfill({ headers: corsHeaders, json: factorChallenge(noTrust) }),
  );
}

/** A Web Push public key of the right form, made up: no private key goes with it. */
export const VAPID_KEY = Buffer.from([4, ...Array.from({ length: 64 }, (_, i) => i + 1)]).toString('base64url');

/** What the page sent to turn sign-in approvals on, and the challenge its proof must sign. */
export type PushEnrolment = { body: Record<string, unknown>; challenge: string };

/** The requests that turn sign-in approvals on. Call it after `factorBoundary`, which answers the challenge too. */
export async function pushEnrolments(page: Page): Promise<PushEnrolment[]> {
  const enrolments: PushEnrolment[] = [];
  // StrictMode can ask for a challenge twice, so the proof is checked against the last one issued.
  let challenge = '';
  await mockRoute(page, challengePath, 'POST', (_request, index) => {
    challenge = `challenge-${index}`;
    return { json: { challenge } };
  });
  await mockRoute(page, '/user/device/push', 'PUT', (request) => {
    enrolments.push({ body: signed(request), challenge });
    return { status: 204 };
  });
  return enrolments;
}

export const DEVICE_CODE = 'WDJB-MJHT';

/**
 * The device page of "Acme CLI"; `deviceInfo` sets the mode and overrides the rest of the answer. A password signs the
 * user in: for another sign-in, route /oidc/device/authenticate after this. Returns the approvals sent. The shapes are
 * the hook's (src/hooks/use-device-verify.ts), because no runtime spec has them.
 */
export async function devicePage(
  page: Page,
  deviceInfo: { mode: 'consent' | 'full_login' | 'passkey' } & Record<string, unknown>,
): Promise<unknown[]> {
  const approvals: unknown[] = [];
  await page.route(
    (url) => url.pathname === '/oidc/device/info',
    (route) =>
      route.fulfill({
        json: {
          user_code: DEVICE_CODE,
          app_name: 'Acme CLI',
          app_id: 'acme-cli',
          resources: [],
          scopes: ['openid'],
          scope_metadata: [{ scope: 'openid', label: 'Confirm who you are', description: "Lets the app know it's you" }],
          csrf_token: 'device-csrf',
          methods: { password: true, passkey: false },
          bot_mode: 'bot_friendly',
          ...deviceInfo,
        },
      }),
  );
  await page.route(
    (url) => url.pathname === '/oidc/device/authenticate',
    (route) => route.fulfill({ json: { approval_ticket: 'approval-ticket', email: 'mailbox@example.com' } }),
  );
  await page.route(
    (url) => url.pathname === '/oidc/device/approve',
    (route) => {
      approvals.push(route.request().postDataJSON());
      return route.fulfill({ json: {} });
    },
  );
  return approvals;
}
