import type { Page, Request } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, password, successUrl, type tokens } from '../tests/email-verification.helpers';
import { corsHeaders, factorChallenge, factorPaths, onFactorPost, onState } from '../tests/enrollment-contract.helpers';
import { NEVER_STORED, SIGNED_IN, signedTokens } from '../tests/hosted-landing.helpers';
import { infoPath, mockHosted, mount } from '../tests/hosted-page.helpers';
import {
  answerTypedCodes,
  expiresAt,
  fillCredentials,
  info,
  MATCH_CODE,
  setupPasswordless,
} from '../tests/passwordless-approval.helpers';
import { challengePath, mockRoute, signed } from '../tests/push-runtime.helpers';
import { mockCompanyLogin } from '../tests/sso.helpers';
import { pickServed, SERVED_BASE } from './entry';

/** Response-only fields the server computes (server src/web/api/app_settings.go). Never in config.app. */
export type Derived = Partial<
  Record<
    | 'defaults'
    | 'sso'
    | 'push'
    | 'google'
    | 'bot_mode'
    | 'anti_bot'
    | 'attack_protection'
    | 'public_client'
    | 'login_app_theme'
    | 'token_delivery'
    | 'registration_requires_proven_email',
    unknown
  >
>;

/** A page that is not Passflow's, such as the sign-in page of a provider, in the centre of the window. */
export const standInPage = (body: string) =>
  `<body style="display:grid;place-content:center;min-height:100vh;margin:0;text-align:center;font-family:sans-serif">${body}</body>`;

/** `config.app.screens` as the server serves it: `<app>` is the demo's own address. */
const servedScreens = (app: Record<string, unknown>) =>
  app.screens ? { screens: JSON.parse(JSON.stringify(app.screens).replaceAll('<app>', appOrigin)) } : {};

/**
 * The one owner of /app/settings. Call it last in mocks(): Playwright tries the newest matching route first, so a
 * helper's own /app/settings route registered before it never answers. Of config.app it serves only the fields the
 * server passes through and `screens`; documentation fields (two_factor_settings, cli_settings, …) are never served.
 */
export async function serveApp(page: Page, app: Record<string, unknown> = {}, derived: Derived = {}): Promise<void> {
  await page.route(
    (url) => url.pathname === '/app/settings',
    (route) =>
      route.fulfill({
        json: { ...SERVED_BASE, defaults: { redirect: successUrl }, ...pickServed(app), ...servedScreens(app), ...derived },
      }),
  );
  // The page after a sign-in is the demo's own (src/dev-signed-in.tsx), not the plain page of the helpers.
  await page.route(`${successUrl}**`, (route) => route.continue());
}

/**
 * Another app's page, at any address of the origin of `address`: the demo's signed-in page, or the page of `demoPath`,
 * which src/main.tsx reads in place of the address. Returns the visits.
 */
export async function serveOtherApp(page: Page, address: string, demoPath = new URL(successUrl).pathname): Promise<Request[]> {
  const visits: Request[] = [];
  await page.route(
    (url) => url.origin === new URL(address).origin,
    async (route) => {
      const request = route.request();
      const response = await route.fetch({ url: appOrigin + new URL(request.url()).pathname });
      if (!request.isNavigationRequest()) return route.fulfill({ response });
      visits.push(request);
      return route.fulfill({ response, body: `${await response.text()}<script>demoPath = '${demoPath}'</script>` });
    },
  );
  return visits;
}

/** The browser is at the other app's `address`, on the page of `serveOtherApp` with this title: the signed-in page, or another. */
export async function expectAtOtherApp(page: Page, address: string, title: string | RegExp = SIGNED_IN): Promise<void> {
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await expect(page).toHaveURL(address);
}

/** Answers `path` with `json`. Returns the bodies sent to it, for the last step to check. */
export async function answerPosts(page: Page, path: string, json: unknown, status = 200): Promise<unknown[]> {
  const bodies: unknown[] = [];
  await page.route(
    (url) => url.pathname === path,
    (route) => {
      bodies.push(route.request().postDataJSON());
      return route.fulfill({ status, json });
    },
  );
  return bodies;
}

/** Types the email and password on the sign-in form, signs in, and checks that the request carried both. */
export async function signInWithPassword(page: Page): Promise<void> {
  const login = page.waitForRequest(
    (request) => new URL(request.url()).pathname === '/auth/login' && request.method() === 'POST',
  );
  await fillCredentials(page);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  expect((await login).postDataJSON()).toMatchObject({ email: 'mailbox@example.com', password });
}

/** The sign-in left for the app's page. The hosted login has the same heading, so the address tells them apart. */
export async function expectSignedInPage(page: Page): Promise<void> {
  await expect(page).toHaveURL((url) => url.href.startsWith(successUrl));
  await expect(page.getByRole('heading', { name: SIGNED_IN })).toBeVisible();
}

/** The end of a sign-in on a `pkce_enabled: true` app: signed in, and no token in the URL. */
export async function expectSignedInPkce(page: Page, answer: ReturnType<typeof tokens>): Promise<void> {
  await expectSignedInPage(page);
  expect(await page.evaluate(() => localStorage.getItem('access'))).toBe(answer.access_token);
  expect(decodeURIComponent(page.url())).not.toContain(answer.access_token);
}

/** What the page asked the server when it started a federated sign-in. */
export type FederatedStart = { method: string; appId: string; state: string; redirectUrl: string };

export type FederatedStartOptions = {
  /** The start path, e.g. '/auth/federated/start/google'. */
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
 * A federated start: a GET navigation the page makes when the provider button is clicked. It is recorded, and it sends
 * the browser on to the same path with `appId` and `continue`, where the server sets its challenge cookie and redirects
 * to the provider (server src/web/api/federated_continue.go). The simulated provider page answers only that address, so
 * an entry that shows the page has passed through it. Its "Continue" link is the callback the server would send the
 * browser to: its own `user_state` in the query, the tokens and the app's `state` in the fragment (server
 * src/web/api/federated.go). A redirect would not do for the first step: Playwright does not route a redirected request.
 * The page that stands in for it replaces itself, so Back leads to the form. Returns a new record on every call.
 */
export async function federatedStart(page: Page, options: FederatedStartOptions): Promise<FederatedStart[]> {
  const { path, provider, defaultRedirect, answer = (start) => signedTokens(undefined, [start.appId]) } = options;
  const starts: FederatedStart[] = [];
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const query = new URL(route.request().url()).searchParams;
      const appId = query.get('appId') ?? '';
      const handle = query.get('continue');
      if (handle === null) {
        starts.push({
          method: route.request().method(),
          appId,
          state: query.get('state') ?? '',
          redirectUrl: query.get('redirect_url') ?? '',
        });
        const next = `${path}?${new URLSearchParams({ appId, continue: `challenge-${starts.length}` })}`;
        return route.fulfill({ contentType: 'text/html', body: `<script>location.replace('${next}')</script>` });
      }
      const start = starts.find((started, index) => handle === `challenge-${index + 1}` && started.appId === appId);
      if (!start) return route.fulfill({ status: 400, body: 'error.api.federated.continue.used' });
      const fragment = new URLSearchParams({ ...answer(start), ...(start.state ? { state: start.state } : {}) });
      const callback = new URL(start.redirectUrl || defaultRedirect);
      callback.searchParams.set('user_state', NEVER_STORED);
      callback.hash = fragment.toString();
      await route.fulfill({
        contentType: 'text/html',
        body: standInPage(`<h1>${provider} sign-in (simulated)</h1><a href="${escapeAttribute(callback.href)}">Continue</a>`),
      });
    },
  );
  return starts;
}

/** The end of a federated sign-in on the hosted login: signed in, with nothing of the callback left in the URL. */
export async function expectHostedLanding(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: SIGNED_IN })).toBeVisible();
  const url = new URL(page.url());
  expect(url.pathname).toBe('/hosted/signin');
  expect(url.hash).toBe('');
  expect(page.url()).not.toContain('access_token');
  expect(url.searchParams.has('user_state')).toBe(false);
}

/**
 * The start of an SSO sign-in: the server answers with the address of the identity provider. The page that stands in for
 * the provider has a "Continue" link to the address `callback` gives for what the start asked. Returns the starts sent.
 * No email has a company login: call `mockCompanyLogin` after it for one that has.
 */
export async function ssoStart(
  page: Page,
  provider: string,
  callback: (start: Record<string, string>) => string,
): Promise<Record<string, string>[]> {
  const authUrl = 'https://idp.acme.example/authorize';
  await mockCompanyLogin(page);
  const starts = (await answerPosts(page, '/auth/sso/start', { auth_url: authUrl })) as Record<string, string>[];
  await page.route(authUrl, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: standInPage(
        `<h1>${provider} sign-in (simulated)</h1><a href="${escapeAttribute(callback(starts.at(-1) ?? {}))}">Continue</a>`,
      ),
    }),
  );
  return starts;
}

/** A sign-in by emailed or texted code. Returns the bodies that asked for the code and that sent it back. */
export async function codeSignIn(page: Page, answer: ReturnType<typeof tokens>) {
  await setupPasswordless(page, { magic: false });
  const starts = await answerPosts(page, '/auth/passwordless/start', { challenge_id: 'code-row', expires_at: expiresAt });
  // The start names no address, so the server answers with the app's first one from redirect_urls.
  const completes = await answerTypedCodes(page, { ...answer, redirect_url: successUrl });
  return { starts, completes };
}

/**
 * A new user asked for a code: one start named `identity`, it may register (the server refuses a new identity when the
 * intention is `auth`), and nobody is signed in before the code.
 */
export async function expectCodeSignUp(page: Page, starts: unknown[], identity: { email: string } | { phone: string }) {
  expect(starts).toEqual([expect.objectContaining({ ...identity, challenge_type: 'otp' })]);
  expect(starts[0]).not.toMatchObject({ intention: 'auth' });
  expect(await page.evaluate(() => localStorage.getItem('access'))).toBeNull();
}

/**
 * One emailed link: the waiting page's next poll reads `approved`, and `pendingPolls` counts the polls before it. The
 * rest is what was sent: to ask for the link, to approve it, and to exchange the code of the approval.
 */
export type EmailedLink = {
  approved: boolean;
  pendingPolls: number;
  starts: unknown[];
  decisions: unknown[];
  exchanges: unknown[];
};

/** The page that asks for a link and waits for its approval. `linkApproval` lets it in. */
export async function linkSignIn(page: Page, answer: ReturnType<typeof tokens>): Promise<EmailedLink> {
  await setupPasswordless(page, { magic: true });
  const link: EmailedLink = {
    approved: false,
    pendingPolls: 0,
    decisions: [],
    starts: await answerPosts(page, '/auth/passwordless/start', {
      challenge_id: 'approval-row',
      expires_at: expiresAt,
      match_code: MATCH_CODE,
    }),
    exchanges: await answerPosts(page, '/auth/pkce_exchange', answer),
  };
  await page.route(
    (url) => url.pathname === '/auth/passwordless/status',
    (route) => {
      const { challenge_id, code_challenge } = route.request().postDataJSON();
      const [start] = link.starts as { code_challenge?: string }[];
      if (challenge_id !== 'approval-row' || !code_challenge || code_challenge !== start?.code_challenge) {
        return route.fulfill({ status: 404, json: {} });
      }
      if (link.approved) return route.fulfill({ json: { status: 'approved', code: 'approved-authz-code' } });
      link.pendingPolls += 1;
      return route.fulfill({ json: { status: 'pending' } });
    },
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
      const decision = route.request().postDataJSON();
      link.decisions.push(decision);
      link.approved = decision.approve === true;
      return route.fulfill({ json: { state: link.approved ? 'approved' : 'rejected' } });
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

/** How the browser must subscribe to push: with a visible notification each time, and the server's key. */
export const PUSH_SUBSCRIPTION = { userVisibleOnly: true, key: [...Buffer.from(VAPID_KEY, 'base64url')] };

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

/** `openid` as the consent and device pages get it: always required, so it has no switch. */
export const OPENID_SCOPE = {
  scope: 'openid',
  label: 'Confirm who you are',
  description: "Lets the service know it's you",
  required: true,
};

/** The claims a scope releases to a third-party app, as the server lists them for the consent and device pages. */
export const scopeClaims = (scope: string, names: string[]) =>
  names.map((name) => ({ entry: `claim:${name}`, name, kind: 'scope', scope }));

/** Answers a POST of the device page. Returns the bodies sent to it, each with the CSRF header it came with. */
export async function devicePosts(page: Page, path: string, json: unknown): Promise<unknown[]> {
  const posts: unknown[] = [];
  await page.route(
    (url) => url.pathname === path,
    (route) => {
      posts.push({ csrf: route.request().headers()['x-passflow-csrf'], ...route.request().postDataJSON() });
      return route.fulfill({ json });
    },
  );
  return posts;
}

/**
 * The device page of "Acme CLI"; `deviceInfo` sets the mode and overrides the rest of the answer, and `signIn` is what
 * the sign-in there answers. The default is a first-party app that asks for `openid` alone: the server lists claims only
 * for a third-party app. Only the right code finds the request. Returns the sign-ins and the approvals sent. The shapes
 * are the hook's
 * (src/hooks/use-device-verify.ts).
 */
export async function devicePage(
  page: Page,
  deviceInfo: { mode: 'consent' | 'full_login' | 'passkey' } & Record<string, unknown>,
  signIn: Record<string, unknown> = {
    approval_ticket: 'approval-ticket',
    email: 'mailbox@example.com',
    device_mode: deviceInfo.mode,
    claims: deviceInfo.claims ?? [],
    required_scopes: ['openid'],
  },
): Promise<{ signIns: unknown[]; approvals: unknown[] }> {
  await page.route(
    (url) => url.pathname === '/oidc/device/info',
    (route) => {
      if (new URL(route.request().url()).searchParams.get('user_code') !== DEVICE_CODE) {
        return route.fulfill({ status: 404, json: { error: 'invalid_request', reason: 'unknown_user_code' } });
      }
      return route.fulfill({
        json: {
          user_code: DEVICE_CODE,
          app_name: 'Acme CLI',
          app_id: 'acme-cli',
          resources: [],
          scopes: ['openid'],
          scope_metadata: [OPENID_SCOPE],
          claims: [],
          csrf_token: 'device-csrf',
          methods: { password: true, passkey: false },
          bot_mode: 'bot_friendly',
          ...deviceInfo,
        },
      });
    },
  );
  return {
    signIns: await devicePosts(page, '/oidc/device/authenticate', signIn),
    approvals: await devicePosts(page, '/oidc/device/approve', { approved: true }),
  };
}

/** Every push approval flow needs this of the server. The keys it signs with are not on the list: it makes them. */
export const PUSH_SERVER =
  'the server has a user activity log, delivers email and is not in FIPS mode ("What the server needs" in the push approval guide)';

/** The props of the hosted login page with its cookie session; the demo is src/dev-cookie-login.tsx. */
export const HOSTED_SESSION_PROPS = {
  PassflowProvider: { hostedSession: true },
  PassflowFlow: { pathPrefix: mount, federatedDisplayMode: 'redirect', federatedLanding: 'login-page' },
};

/** Every hosted session flow needs this of the server. Before v0.182.0 the login page kept tokens in the tab. */
export const HOSTED_SESSION_SERVER =
  'the server is v0.182.0 or later: it answers POST /auth/session/info, and its login page sets hostedSession';

/** Who the hosted session is signed in as, by its account. 'new-person' is who `signInWithPassword` signs in. */
const HOSTED_EMAILS = { 'previous-person': 'maria@example.com', 'new-person': 'mailbox@example.com' };

/** The page names the account the person is signed in with. */
export const expectSignedInAs = (page: Page, person: keyof typeof HOSTED_EMAILS): Promise<void> =>
  expect(page.getByText(`You're signed in as ${HOSTED_EMAILS[person]}.`, { exact: true })).toBeVisible();

/**
 * The hosted login page with its cookie session: `mockHosted`, with `/app/settings` served from the config. `account` is
 * who the cookie is for, null for nobody, or the status that the read of the session fails with.
 */
export async function hostedSession(
  page: Page,
  config: Record<string, unknown> | undefined,
  account: NonNullable<Parameters<typeof mockHosted>[1]>['account'] = null,
) {
  const server = await mockHosted(page, { account, emails: HOSTED_EMAILS });
  await serveApp(page, config, { defaults: {} });
  return server;
}

/** Every read of the session, and every request to `paths`, came with the CSRF header and without a token. */
export function expectCookieRequests(server: Awaited<ReturnType<typeof mockHosted>>, ...paths: string[]): void {
  for (const path of [infoPath, ...paths]) {
    const sent = server.requests(path);
    expect(sent.length, path).toBeGreaterThan(0);
    for (const headers of sent.map((request) => request.headers())) {
      expect(headers['x-passflow-csrf'], path).toBe('1');
      expect(headers.authorization, path).toBeUndefined();
    }
  }
}

/** The browser keeps no token: none in a cookie, in the storage of any origin, or in this tab. */
export async function expectNoTokenKept(page: Page): Promise<void> {
  const kept = [await page.context().storageState(), await page.evaluate(() => ({ ...sessionStorage }))];
  // Every JWT starts with these letters.
  expect(JSON.stringify(kept)).not.toContain('eyJ');
}
