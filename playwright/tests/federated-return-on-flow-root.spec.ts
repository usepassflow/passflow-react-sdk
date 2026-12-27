import { generateKeyPairSync, sign } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, errorBody, jwt, tokens } from './email-verification.helpers';
import { factorChallenge, factorPaths } from './enrollment-contract.helpers';
import { waitForRequestsSoFar } from './network.helpers';

// A sign-in that returns to the flow's root (/in-app, /cookie-login), which names no screen: the flow moves on to its
// sign-in page, and what the server answered with must survive the move.
const EMAIL = 'ada@example.com';
const APP = 'test_app_id';
const KEY_ID = 'return-key';
const STATE = 'sign-in-state';
const SECRET = /[?&#](code|access_token|refresh_token|id_token|tfa_token)=/;
const serverKey = generateKeyPairSync('ec', { namedCurve: 'P-256' });

// Signed the way the server signs them: core verifies tokens that arrive in the URL.
const signed = (claims: Record<string, unknown>) => {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${part({ alg: 'ES256', typ: 'JWT', kid: KEY_ID })}.${part({
    sub: 'federated-user',
    iss: `${appOrigin}/`,
    aud: [APP],
    exp: 4102444800,
    ...claims,
  })}`;
  const signature = sign('sha256', Buffer.from(body), { key: serverKey.privateKey, dsaEncoding: 'ieee-p1363' });
  return `${body}.${signature.toString('base64url')}`;
};

const tokenFragment = () =>
  new URLSearchParams({
    access_token: signed({ type: 'access' }),
    refresh_token: signed({ type: 'refresh' }),
    id_token: signed({ type: 'id_token', email: EMAIL }),
  });

const installServer = async (page: Page, options: { pkce: boolean; scopes?: string[] }) => {
  await page.route('**/.well-known/openid-configuration', (route) => route.fulfill({ json: { issuer: `${appOrigin}/` } }));
  await page.route('**/.well-known/jwks.json', (route) =>
    route.fulfill({
      json: { keys: [{ ...serverKey.publicKey.export({ format: 'jwk' }), kid: KEY_ID, alg: 'ES256', use: 'sig' }] },
    }),
  );
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: {
        type: 'web',
        active: true,
        pkce_enabled: options.pkce,
        auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password' } }],
        defaults: { scopes: options.scopes },
      },
    }),
  );
};

/** The proof key core kept in this tab before it left for the sign-in. */
const seedProofKey = (page: Page, key: 'passflow_oidc_pkce' | 'passflow_federated_pkce') =>
  page.addInitScript(
    ([name, slot]) => {
      if (new URLSearchParams(window.location.search).has('code')) window.sessionStorage.setItem(name, slot);
    },
    [
      key,
      JSON.stringify({
        verifier: `verifier-${'v'.repeat(43)}`,
        state: STATE,
        clientId: APP,
        redirectUri: `${appOrigin}/in-app`,
        scopes: ['email'],
        expiresAt: Date.now() + 600_000,
      }),
    ] as const,
  );

/** Opens the landing from another page, and records every address the tab shows. */
const land = async (page: Page, address: string) => {
  await page.route('**/before', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Before</h1>' }));
  await page.goto('/before');
  const shown: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) shown.push(frame.url());
  });
  await page.goto(address);
  return shown;
};

/** The landing leaves the address once, never comes back to it, and has no entry of its own in the history. */
const expectNoSecretLeft = async (page: Page, shown: string[]) => {
  expect(page.url()).not.toMatch(SECRET);
  const cleaned = shown.findIndex((url) => !SECRET.test(url));
  expect(cleaned).toBeGreaterThan(0);
  expect(shown.slice(cleaned).filter((url) => SECRET.test(url))).toEqual([]);
  await page.goBack();
  await expect(page).toHaveURL('/before');
  expect(shown.slice(cleaned).filter((url) => SECRET.test(url))).toEqual([]);
};

const accountButton = (page: Page, email: string) => page.getByRole('button', { name: new RegExp(email) });

for (const path of ['/in-app', '/in-app/signin', '/in-app?router=memory']) {
  test(`a federated return with tokens to ${path} signs the user in`, async ({ page }) => {
    await installServer(page, { pkce: false });
    const shown = await land(page, `${path}#${tokenFragment()}`);
    await expect(accountButton(page, EMAIL)).toBeVisible();
    await expectNoSecretLeft(page, shown);
  });
}

test('a federated return with tokens to the root of a page that still has to learn its app signs the user in', async ({ page }) => {
  await installServer(page, { pkce: false });
  await page.route(
    (url) => url.pathname === '/settings',
    (route) => route.fulfill({ json: { login_app: { app_id: APP } } }),
  );
  const shown = await land(page, `/hosted#${tokenFragment()}`);
  await expect(page.getByRole('heading', { name: "You're signed in" })).toBeVisible();
  await expectNoSecretLeft(page, shown);
});

for (const [name, slot, query, endpoint] of [
  ['hosted', 'passflow_oidc_pkce', `code=landing-code&state=${STATE}`, '**/oidc/token'],
  ['federated', 'passflow_federated_pkce', 'code=landing-code&user_state=state', '**/auth/pkce_exchange'],
] as const) {
  for (const router of ['browser', 'hash', 'memory', 'controlled-hash']) {
    test(`a ${name} return with a code to the flow's root signs the user in, router ${router}`, async ({ page }) => {
      await installServer(page, { pkce: true });
      await seedProofKey(page, slot);
      let exchanges = 0;
      await page.route(endpoint, (route) => {
        exchanges += 1;
        return route.fulfill({ json: tokens() });
      });
      const shown = await land(page, `/in-app?router=${router}&${query}`);
      await expect(accountButton(page, 'mailbox@example.com')).toBeVisible();
      expect(exchanges).toBe(1);
      await expectNoSecretLeft(page, shown);
    });
  }
}

// The page a hosted sign-in started on is an address of the page, whatever history the flow keeps.
for (const landing of ['a code', 'tokens'] as const) {
  // Tokens arrive in the fragment, which a hash flow uses for its own path: the README rules that pair out.
  for (const router of landing === 'tokens' ? ['browser', 'memory'] : ['browser', 'hash', 'memory']) {
    test(`a hosted return with ${landing} goes on to the page it started on, router ${router}`, async ({ page }) => {
      const start = `/in-app/settings?router=${router}&tab=2`;
      await installServer(page, { pkce: landing === 'a code' });
      await seedProofKey(page, 'passflow_oidc_pkce');
      await page.addInitScript((path) => {
        if (/[?&#](code|access_token)=/.test(window.location.href)) window.sessionStorage.setItem('passflow_return_to', path);
      }, start);
      let exchanges = 0;
      await page.route('**/oidc/token', (route) => {
        exchanges += 1;
        return route.fulfill({ json: tokens() });
      });
      const documents: string[] = [];
      page.on('request', (request) => {
        if (request.isNavigationRequest()) documents.push(new URL(request.url()).pathname);
      });
      const answer = landing === 'a code' ? `&code=landing-code&state=${STATE}` : `#${tokenFragment()}`;
      const shown = await land(page, `/in-app?router=${router}${answer}`);

      await expect(page).toHaveURL(start);
      await expect(accountButton(page, landing === 'a code' ? 'mailbox@example.com' : EMAIL)).toBeVisible();
      await waitForRequestsSoFar(page);
      await expect(page).toHaveURL(start);
      expect(await page.evaluate(() => window.sessionStorage.getItem('passflow_return_to'))).toBeNull();
      expect(exchanges).toBe(landing === 'a code' ? 1 : 0);
      // Only a flow whose own history is not the address bar's loads the page, and once.
      expect(documents).toEqual(['/before', '/in-app', ...(router === 'browser' ? [] : ['/in-app/settings'])]);
      await expectNoSecretLeft(page, shown);
    });
  }
}

test('a federated return whose code is refused because the app is not set up says so, and Go back opens the form', async ({
  page,
}) => {
  await installServer(page, { pkce: true });
  await seedProofKey(page, 'passflow_federated_pkce');
  await page.route('**/auth/pkce_exchange', (route) =>
    route.fulfill({ status: 403, json: errorBody('error.api.origin.not.allowed', 'Operator detail', 403, '/auth/pkce_exchange') }),
  );
  await land(page, '/in-app?code=landing-code&user_state=state');
  await expect(
    page.getByText('This service is not set up correctly. Contact its administrator.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Operator detail')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /try again/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Go back', exact: true }).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
});

test("a federated return to a cookie app signs the user in, also when the app's scopes arrive first", async ({ page }) => {
  await installServer(page, { pkce: true, scopes: ['openid', 'email', 'custom.read'] });
  await seedProofKey(page, 'passflow_federated_pkce');
  const settingsRead = page.waitForResponse('**/app/settings');
  let exchanges = 0;
  await page.route('**/auth/pkce_exchange', async (route) => {
    exchanges += 1;
    await settingsRead;
    const { id_token, expires_in } = tokens();
    await route.fulfill({ json: { token_delivery: 'cookie', cookies: ['access', 'refresh'], id_token, expires_in } });
  });
  await page.route('**/user/me', (route) => route.fulfill({ json: { id: 'email-code-test-user' } }));
  await land(page, '/in-app?code=landing-code&user_state=state');
  await expect(accountButton(page, 'mailbox@example.com')).toBeVisible();
  expect(exchanges).toBe(1);
});

for (const path of ['/in-app', '/cookie-login']) {
  test(`an error answer to ${path} shows the error`, async ({ page }) => {
    await installServer(page, { pkce: false });
    await page.route('**/auth/session/info', (route) =>
      route.fulfill({ status: 401, json: { error: { id: 'error.hosted_session.required', message: 'No session', status: 401 } } }),
    );
    const answer = new URLSearchParams({ appid: APP, error: 'error.federated.app.redirect.not.allowed', message: 'Refused' });
    await page.goto(`${path}?${answer}`);
    await expect(
      page.getByText("We couldn't continue this authentication request. Return to the service and try again.", { exact: true }),
    ).toBeVisible();
  });
}

test('a hosted-session return with a code to the root ends signed in', async ({ page }) => {
  await installServer(page, { pkce: true });
  await seedProofKey(page, 'passflow_federated_pkce');
  await page.route('**/auth/pkce_exchange', (route) => route.fulfill({ json: { hosted_session: true } }));
  await page.route('**/auth/session/info', (route) =>
    route.fulfill({ json: { sub: 'user', acr: '1', auth_time: 1700000000, expires_at: 4102444800, app_id: APP } }),
  );
  const shown = await land(page, `/cookie-login?appid=${APP}&code=landing-code&user_state=state`);
  await expect(page.getByRole('heading', { name: "You're signed in" })).toBeVisible();
  await expectNoSecretLeft(page, shown);
});

test('a hosted-session return that owes its second factor asks for the code', async ({ page }) => {
  await installServer(page, { pkce: false });
  await page.route('**/auth/2fa/enrollment', (route) => route.fulfill({ json: { enrollment: 'verify', totp_digits: 6 } }));
  await page.route(`**${factorPaths.challenge}`, (route) => route.fulfill({ json: factorChallenge({ totp_digits: 6 }) }));
  const tfaToken = jwt({ type: '2fa', aud: [APP], challenge_id: 'federated-factor' });
  const shown = await land(page, `/cookie-login#tfa_token=${encodeURIComponent(tfaToken)}`);
  await expect(page.getByText('Enter the 6-digit code from your authenticator app')).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === '/cookie-login/two-factor-verify');
  await expectNoSecretLeft(page, shown);
});
