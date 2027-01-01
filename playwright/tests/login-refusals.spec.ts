import type { Page } from '@playwright/test';
import { tenantFixture } from '../../src/test/tenant-members-fixtures';
import { expect, test } from '../fixture';
import { DEVICE_CODE, devicePage, devicePosts } from '../usecases/mocks';
import {
  apiOrigin, appOrigin, errorBody, password, setupEmailFlow, submitCredentials,
} from './email-verification.helpers';
import { factorPaths } from './enrollment-contract.helpers';
import { complete, start, stubFedCM, waitForNativeReady } from './google-native.helpers';
import { signedJwt, signedTokens } from './hosted-landing.helpers';
import {
  address, app as hostedApp, expectFactor, expectForm, factor, formSelector, invite, mockHosted, submit, watchFor,
} from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { setupPasswordless } from './passwordless-approval.helpers';
import { mockRoute } from './push-runtime.helpers';
import appSettings from './responses/app-settings-default.json';
import googleSettings from './responses/app-settings-google-native.json';
import {
  expectAppAt, gateAppId, mockGateServer, signedIn, signInForm, useGateApp,
} from './sign-in-gate.helpers';
import { companyAddress, connectionButton, mockCompany, okta } from './sso.helpers';
import { region as membersRegion } from './tenant-members.helpers';
import { publicKeyOptions, stubPasskey } from './two-factor-passkey.helpers';

const gateId = 'error.api.login_gate.refused';
const hookId = 'error.api.hook.denied';
const defaultGate = "You don't have access to this app.";
const defaultHook = 'This sign-in was refused.';
const queryCopy = 'This is not an explanation from the app.';
const serverCopy = 'This account is not on the access list.';

const text = (page: Page, copy: string) => page.getByText(copy, { exact: true });
const refusal = (path: string, id: string, message: string) => ({
  status: 403,
  json: errorBody(id, message, 403, path),
});
const refusedPost = (page: Page, path: string, id: string = gateId, message: string = serverCopy) =>
  mockRoute(page, path, 'POST', () => refusal(path, id, message));

test.beforeEach(async ({ page }) => {
  await page.context().route(
    (url) => /^https?:$/.test(url.protocol) && url.origin !== appOrigin,
    (route) => route.abort(),
  );
});

for (const { surface, path, id } of [
  { surface: 'hosted sign-in', path: '/auth/login', id: gateId },
  { surface: 'app sign-up', path: '/auth/register', id: gateId },
  { surface: 'app sign-up', path: '/auth/register', id: hookId },
]) {
  test(`REQ-1 REQ-2 REQ-14 ${surface} shows ${id} as plain text without resubmitting`, async ({ page }) => {
    const literal = '<b>Access is limited to invited people.</b>';
    const hosted = surface === 'hosted sign-in';
    if (hosted) await mockHosted(page);
    else await setupEmailFlow(page);
    const posts = await refusedPost(page, path, id, `  ${literal}  `);

    if (hosted) {
      await page.goto(address('/signin'));
      await submit(page);
    } else {
      await submitCredentials(page, 'signup');
    }

    const alert = page.getByRole('alert');
    await expect(alert).toHaveText(literal);
    await expect(alert.locator('b')).toHaveCount(0);
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue('mailbox@example.com');
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue(password);
    await expect(page.getByRole('button', { name: hosted ? 'Sign In' : 'Sign Up', exact: true })).toBeEnabled();
    await waitForRequestsSoFar(page, apiOrigin);
    expect(posts).toHaveLength(1);
  });
}

test('REQ-3 a refused authenticator code stays on verification without another submission', async ({ page }) => {
  await mockHosted(page);
  await mockRoute(page, '/auth/login', 'POST', () => ({ json: factor }));
  const verifications = await refusedPost(page, factorPaths.totp);
  await page.goto(address('/signin'));
  await submit(page);
  await expectFactor(page);

  const code = page.getByRole('textbox', { name: 'Verification code' });
  await code.pressSequentially('123456');
  await expect(page.getByRole('alert')).toHaveText(serverCopy);
  await expect(code).toBeVisible();
  await waitForRequestsSoFar(page, apiOrigin);
  expect(verifications).toHaveLength(1);
});

function observeCopy(page: Page, copies: string[]) {
  return page.addInitScript((markers) => {
    const seen: string[] = [];
    const look = (value: string | null) => {
      for (const marker of markers) {
        if (value?.includes(marker) && !seen.includes(marker)) seen.push(marker);
      }
    };
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'characterData') {
          look(record.oldValue);
          look(record.target.textContent);
        } else {
          record.addedNodes.forEach((node) => look(node.textContent));
          record.removedNodes.forEach((node) => look(node.textContent));
        }
      }
      document.documentElement.dataset.observedRefusalCopy = JSON.stringify(seen);
    }).observe(document, { childList: true, subtree: true, characterData: true, characterDataOldValue: true });
  }, copies);
}

test('REQ-5 REQ-6 REQ-14 hosted redirect waits for app copy and clears it on the next sign-in', async ({ page }) => {
  await mockHosted(page);
  const literal = '<b>Ask your team to add you to this app.</b>';
  await observeCopy(page, [queryCopy, defaultGate, literal]);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route((url) => url.pathname === '/app/settings', async (route) => {
    await held;
    await route.fulfill({ json: {
      ...appSettings, id: hostedApp, active: true, pkce_enabled: false, force_passwordless_login: false,
      login_gate_refusal_text: `  ${literal}  `,
    } });
  });
  const posts = await refusedPost(page, '/auth/login', hookId);
  const settingsRead = page.waitForRequest((request) => new URL(request.url()).pathname === '/app/settings');
  await page.goto(`${appOrigin}/cookie-login/signin?${new URLSearchParams({ error: gateId, message: queryCopy })}`);
  try {
    await settingsRead;
    for (const copy of [queryCopy, defaultGate, literal]) await expect(text(page, copy)).toHaveCount(0);
  } finally {
    release();
  }

  await expect(text(page, literal)).toBeVisible();
  await expectForm(page);
  // Seeing the app's text proves the observer ran; it must not have seen either of the other messages.
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.observedRefusalCopy))
    .toBe(JSON.stringify([literal]));
  await submit(page);
  await expect(page.getByRole('alert')).toHaveText(serverCopy);
  await expect(text(page, literal)).toHaveCount(0);
  expect(posts).toHaveLength(1);
});

for (const { label, setting, failed, flow = '/signin', error = gateId, expected = defaultGate } of [
  { label: 'a blank settings message', setting: '  ' },
  { label: 'a settings message that is not a string', setting: 123 },
  { label: 'unavailable settings after a gate refusal', failed: true },
  { label: 'unavailable settings after a hook refusal', failed: true, error: hookId, expected: defaultHook },
  { label: 'a gate refusal on sign-up', flow: '/signup', setting: serverCopy, expected: serverCopy },
]) {
  test(`REQ-5 REQ-6 hosted redirect shows the right copy for ${label}`, async ({ page }) => {
    await mockHosted(page);
    await page.route((url) => url.pathname === '/app/settings', (route) => {
      if (failed) {
        return route.fulfill({
          status: 403,
          json: errorBody('error.api.forbidden', 'Settings could not be read.', 403, '/app/settings'),
        });
      }
      return route.fulfill({
        json: {
          ...appSettings,
          id: hostedApp,
          active: true,
          pkce_enabled: false,
          force_passwordless_login: false,
          login_gate_refusal_text: setting,
        },
      });
    });

    await page.goto(address(flow, { error, message: queryCopy }));
    await expect(text(page, expected)).toBeVisible();
    await expect(text(page, queryCopy)).toHaveCount(0);
    if (failed) {
      await expect(page.getByRole('button', { name: 'Go back', exact: true })).toBeEnabled();
      await expect(page.getByLabel('Email', { exact: true })).toHaveCount(0);
    } else {
      await expectForm(page);
      if (flow === '/signup') await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
    }
  });
}

test('REQ-5 REQ-6 a company login shows the settings explanation above its sign-in button', async ({ page }) => {
  await mockCompany(page);
  await page.route((url) => url.pathname === '/app/settings', (route) => route.fulfill({ json: {
    ...appSettings, id: hostedApp, active: true, pkce_enabled: false,
    sso: { enabled: true, only: false, connections: [okta] },
    login_gate_refusal_text: serverCopy,
  } }));
  await page.goto(companyAddress({ error: gateId, message: queryCopy }));

  const explanation = text(page, serverCopy);
  const button = connectionButton(page);
  await expect(explanation).toBeVisible();
  await expect(button).toBeEnabled();
  expect((await explanation.boundingBox())!.y).toBeLessThan((await button.boundingBox())!.y);
  await expect(text(page, queryCopy)).toHaveCount(0);
});

for (const [error, expected] of [[gateId, serverCopy], [hookId, defaultHook]] as const) {
  test(`REQ-3 REQ-5 REQ-7 REQ-8 ${error} suppresses the passive Google picker but a click still opens it`, async ({ page }) => {
    await mockHosted(page);
    await page.route((url) => url.pathname === '/app/settings', (route) => route.fulfill({ json: {
      ...appSettings, id: hostedApp, active: true, pkce_enabled: false, force_passwordless_login: false,
      auth_strategies: googleSettings.auth_strategies,
      bot_mode: 'bot_friendly',
      google: { ...googleSettings.google, token_delivery: 'cookie' },
      login_gate_refusal_text: serverCopy,
    } }));
    await stubFedCM(page, 'hold');
    await page.addInitScript((app) => {
      if (location.pathname === '/cookie-login/signin') localStorage.setItem('passflow_last_sign_in_method_' + app, 'google');
    }, hostedApp);
    await mockRoute(page, start, 'POST', () => ({ json: { challenge_id: 'native-1', nonce: 'nonce-1', expires_in: 600 } }));
    const completions = await refusedPost(page, complete, error, 'Google sign-in was refused for this account.');
    const pickerCalls = () => page.evaluate(() => window.__fedcm.calls.map(({ mode }) => mode));
    const google = page.getByRole('button', { name: /^google$/i });

    // Control: the same returning user really is eligible for a passive picker without a refusal.
    await page.goto(address('/signin'));
    await expect.poll(pickerCalls).toEqual(['passive']);

    await page.goto(address('/signin', { error, message: queryCopy }));
    await expect(text(page, expected)).toBeVisible();
    if (error === hookId) await expect(text(page, serverCopy)).toHaveCount(0);
    await expect(text(page, queryCopy)).toHaveCount(0);
    await expect(google).toBeEnabled();
    await waitForNativeReady(page);
    await waitForRequestsSoFar(page, apiOrigin);
    expect(await pickerCalls()).toEqual([]);

    await google.click();
    await expect.poll(pickerCalls).toEqual(['active']);
    await page.evaluate(() => window.__fedcm.release?.());
    await expect(page.getByRole('alert')).toHaveText('Google sign-in was refused for this account.');
    await expect(text(page, expected)).toHaveCount(0);
    await waitForRequestsSoFar(page, apiOrigin);
    expect(completions).toHaveLength(1);
    expect(await pickerCalls()).toEqual(['active']);

    await page.goto(address('/signin', { error, message: queryCopy, invite_token: invite() }));
    await expect(text(page, expected)).toBeVisible();
    await expect(page.getByText(/open your invitation link again/i)).toHaveCount(0);
  });
}

test('REQ-9 automatic device passkey refusal shows the description without retry or approval', async ({ page }) => {
  await stubPasskey(page);
  const { approvals } = await devicePage(page, {
    mode: 'passkey', user_code: undefined, methods: { password: true, passkey: true },
  });
  const starts = await devicePosts(page, '/oidc/device/passkey/start', {
    passkey_challenge_id: 'device-passkey', publicKey: publicKeyOptions,
  });
  const authentications = await mockRoute(page, '/oidc/device/authenticate', 'POST', () => ({
    status: 403,
    json: { error: 'access_denied', reason: 'login_gate_refused', error_description: serverCopy },
  }));
  await page.goto('/oidc/device');
  await page.getByLabel('Code', { exact: true }).fill(DEVICE_CODE);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();

  await expect(text(page, serverCopy)).toBeVisible();
  await expect(page.getByText('access_denied')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
  await waitForRequestsSoFar(page);
  expect(starts).toHaveLength(1);
  expect(authentications).toHaveLength(1);
  expect(approvals).toEqual([]);
});

const refreshPath = '/auth/refresh';
const membersPath = '/members';
const storedTokens = (page: Page) => page.evaluate(() =>
  ['access', 'refresh', 'id_token'].map((key) => localStorage.getItem(key)),
);

async function guardedSession(page: Page) {
  const now = Date.now();
  await page.clock.install({ time: now });
  await mockGateServer(page);
  await useGateApp(page);
  const tenant = tenantFixture();
  const tenantPath = `/user/tenant/${tenant.tenant_id}`;
  await mockRoute(page, tenantPath, 'GET', () => ({ json: tenant }));
  await mockRoute(page, `${tenantPath}/invitations`, 'GET', () => ({ json: { invites: [] } }));

  const aud = [gateAppId];
  const accessClaims = {
    type: 'access', aud, scopes: ['openid', 'email'],
    tenants: [{ id: tenant.tenant_id, name: tenant.tenant_name, roles: ['owner'], groups: [] }],
  };
  const access = signedJwt({ ...accessClaims, exp: Math.floor(now / 1000) + 600 });
  const { refresh_token: refresh, id_token: id } = signedTokens(undefined, aud, 'mailbox@example.com');
  await signedIn(page, { access, refresh, id_token: id! });
  return {
    initial: [access, refresh, id],
    accessClaims,
    // Enter the 30-second expiry window. Opening /members is what makes the SDK need a token.
    expireSoon: () => page.clock.fastForward(580_000),
  };
}

for (const [status, id, note] of [
  [403, gateId, 'gate refusal'],
  [401, 'error.token.blocked', 'blocked token (existing behavior)'],
] as const) {
  test(`REQ-11 refresh with ${note} clears tokens and opens login`, async ({ page }) => {
    const session = await guardedSession(page);
    const posts = await mockRoute(page, refreshPath, 'POST', () => ({
      status, json: errorBody(id, serverCopy, status, refreshPath),
    }));
    await page.goto('/notes');
    await expectAppAt(page, '/notes');
    expect(await storedTokens(page)).toEqual(session.initial);

    await session.expireSoon();
    await page.goto(membersPath);
    await expect.poll(() => posts.length).toBeGreaterThan(0);
    await expect(signInForm(page)).toBeVisible({ timeout: 15_000 });
    await expect(membersRegion(page)).toHaveCount(0);
    await expect(page).toHaveURL(`${appOrigin}/signin`);
    expect(await storedTokens(page)).toEqual([null, null, null]);
    for (const copy of [serverCopy, defaultGate]) await expect(text(page, copy)).toHaveCount(0);
    await waitForRequestsSoFar(page, apiOrigin);
    expect(posts.length).toBeGreaterThan(0);
    if (status === 403) expect(posts.length).toBeLessThanOrEqual(3);
  });
}

test('REQ-12 existing behavior: a 503 refresh keeps the session and a later refresh replaces its tokens', async ({ page }) => {
  const session = await guardedSession(page);
  const next = {
    ...signedTokens(undefined, [gateAppId], 'mailbox@example.com'),
    access_token: signedJwt(session.accessClaims),
  };
  const noLogin = await watchFor(page, formSelector);
  let available = false;
  await mockRoute(page, refreshPath, 'POST', () => available
    ? { json: { ...next, token_type: 'Bearer', expires_in: 3600 } }
    : {
      status: 503, headers: { 'Retry-After': '5' },
      json: errorBody('error.api.hook.unavailable', 'Temporarily unavailable.', 503, refreshPath),
    });
  await page.goto('/notes');
  await expectAppAt(page, '/notes');

  await session.expireSoon();
  const [unavailable] = await Promise.all([
    page.waitForResponse((response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === refreshPath && response.status() === 503,
      { timeout: 10_000 },
    ),
    page.goto(membersPath),
  ]);
  await unavailable.finished();
  expect(await storedTokens(page)).toEqual(session.initial);
  await expect(page).toHaveURL(appOrigin + membersPath);

  available = true;
  await page.reload();
  await expect.poll(async () => (await storedTokens(page)).slice(0, 2), { timeout: 15_000 }).toEqual([
    next.access_token, next.refresh_token,
  ]);
  await expect(membersRegion(page).getByRole('list', { name: /^Members \(\d+\)$/ })).toBeVisible();
  await expect(page).toHaveURL(appOrigin + membersPath);
  await noLogin();
});

for (const silent of [false, true]) {
  test(`REQ-13 a refused second-app exchange ${silent ? 'returns interaction_required without a form' : 'leaves one usable sign-in without navigating'}`, async ({ page }) => {
    await setupPasswordless(page, { pkce: false });
    const parent = 'second-app-request';
    const callback = 'https://relying-party.example.test/callback';
    const state = 'second-app-state';
    const promptMetadata = silent ? { oidc_prompt_none: true } : {};
    await mockRoute(page, '/oidc/requests/' + parent, 'GET', () => ({
      json: { request_id: parent, app_name: 'Notes', redirect_uri: callback, state, ...promptMetadata },
    }));
    const exchange = '/auth/session/exchange';
    const exchanges = await refusedPost(page, exchange);
    const logins = await refusedPost(page, '/auth/login');
    await page.route(callback + '**', (route) => route.fulfill({
      contentType: 'text/html', body: '<h1>Relying party</h1>',
    }));
    const documents: string[] = [];
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.resourceType() === 'document') documents.push(request.url());
    });
    const noForm = silent ? await watchFor(page, formSelector) : undefined;
    const search = new URLSearchParams({ appid: 'notes', parent_challenge_id: parent });
    const url = `${appOrigin}/hosted/signin?${search}`;
    await page.goto(url);

    if (silent) {
      await expect(page.getByRole('heading', { name: 'Relying party' })).toBeVisible();
      await expect(page).toHaveURL((target) =>
        target.origin + target.pathname === callback &&
        target.searchParams.get('error') === 'interaction_required' &&
        !target.searchParams.has('code'),
      );
      await noForm?.();
      expect(logins).toHaveLength(0);
      expect(documents).toHaveLength(2);
    } else {
      await expectForm(page);
      await expect(page).toHaveURL(url);
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(text(page, serverCopy)).toHaveCount(0);
      await expect(text(page, defaultGate)).toHaveCount(0);
      await waitForRequestsSoFar(page, apiOrigin);
      expect(exchanges).toHaveLength(1);
      expect(logins).toHaveLength(0);

      await submit(page);
      await expect(page.getByRole('alert')).toHaveText(serverCopy);
      await expectForm(page);
      await waitForRequestsSoFar(page, apiOrigin);
      expect(logins).toHaveLength(1);
      expect(documents).toEqual([url]);
    }
    expect(exchanges).toHaveLength(1);
  });
}
