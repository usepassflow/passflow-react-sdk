import { createHash } from 'node:crypto';
import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { corsHeaders } from './enrollment-contract.helpers';
import { errorBody } from './email-verification.helpers';
import appSettings from './responses/app-settings-default.json';
import { setupPasswordless, successUrl } from './passwordless-approval.helpers';

// A social button and an SSO connection start on a bot_friendly app. With `attack_protection.challenge` in the app's
// settings core POSTs the start, so the server can force a check on it; without it the start stays a GET navigation.
// Every Passflow URL and the identity provider are mocked.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const api = 'http://localhost:5432';
const providerUrl = 'https://idp.example.test/authorize?state=forced';
const antiBotCopy = 'We could not confirm you are human. Try again.';
const checking = 'Checking your browser…';
const okta = { connection_id: 'okta-1', display_name: 'Acme Okta', protocol: 'oidc' };

const preflight = (route: Route) =>
  route.fulfill({
    status: 204,
    headers: { ...corsHeaders, 'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*' },
  });

/** The app's settings: bot_friendly, password and Google, one SSO connection, and the attack protection given. */
const routeSettings = async (page: Page, attackProtection?: Record<string, unknown>) => {
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: {
        ...appSettings,
        active: true,
        pkce_enabled: false,
        force_passwordless_login: false,
        bot_mode: 'bot_friendly',
        defaults: { redirect: successUrl },
        auth_strategies: [
          { strategy: { identity: 'email', challenge: 'password', transport: 'none' }, type: 'internal' },
          { strategy: { fim_type: 'google' }, type: 'fim' },
        ],
        connections: [{ id: 'okta-1', name: 'Acme Okta', provider: 'oidc' }],
        ...(attackProtection ? { attack_protection: attackProtection } : {}),
      },
    }),
  );
};

/** A cross-origin POST the test answers in order. */
async function answerPosts(page: Page, path: string, answers: Array<{ status?: number; json: unknown }>) {
  const posts: Array<{ headers: Record<string, string>; body: unknown }> = [];
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return preflight(route);
      if (request.method() !== 'POST') return route.fallback();
      const index = posts.push({ headers: request.headers(), body: request.postDataJSON() }) - 1;
      const answer = answers[Math.min(index, answers.length - 1)]!;
      await route.fulfill({ status: answer.status ?? 200, json: answer.json, headers: corsHeaders });
    },
  );
  return posts;
}

const forcedRefusal = (path: string, id = 'error.api.anti_bot.required') => ({
  status: 403,
  json: { ...errorBody(id, 'Anti-bot check required', 403, path), anti_bot: { provider: 'builtin' } },
});

/** The built-in check's challenge, held until the test releases it so the status can be seen. */
const holdBuiltinChallenge = async (page: Page) => {
  const salt = 'forced-salt';
  const challenge = {
    algorithm: 'SHA-256',
    app: 'non-default-app',
    exp: 4102444800,
    max: 8,
    salt,
    challenge: createHash('sha256').update(`${salt}:3`).digest('hex'),
    signature: 'server-signature',
  };
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/auth/anti-bot/challenge', async (route) => {
    if (route.request().method() === 'OPTIONS') return preflight(route);
    await held;
    await route.fulfill({ json: challenge, headers: corsHeaders });
  });
  return release;
};

/** The identity provider's page, and the GET start's address on the Passflow server. */
const routeDestinations = async (page: Page) => {
  const reached: string[] = [];
  await page.route(`${providerUrl.split('?')[0]}**`, async (route) => {
    reached.push(route.request().url());
    await route.fulfill({ contentType: 'text/html', body: '<h1>Identity provider</h1>' });
  });
  const getStarts: string[] = [];
  await page.route(
    (url) => url.origin === api && url.pathname.startsWith('/auth/federated/start/'),
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      getStarts.push(route.request().url());
      await route.fulfill({ contentType: 'text/html', body: '<h1>Passflow start</h1>' });
    },
  );
  return { reached, getStarts };
};

const status = (page: Page) => page.getByRole('status').filter({ hasText: checking });

test.beforeEach(async ({ page }) => {
  await setupPasswordless(page, { pkce: false });
});

for (const flow of ['signin', 'signup'] as const) {
  test.describe(`the ${flow} social button`, () => {
    const startPath = '/auth/federated/start/google';

    test('a forced built-in check shows "Checking your browser…", resends once and goes to the provider', async ({ page }) => {
      await routeSettings(page, { challenge: true });
      const { reached } = await routeDestinations(page);
      const starts = await answerPosts(page, startPath, [forcedRefusal(startPath), { json: { auth_url: providerUrl } }]);
      const release = await holdBuiltinChallenge(page);

      await page.goto(`http://localhost:5173/web/${flow}`);
      await page.getByRole('button', { name: /google/i }).click();

      await expect(status(page)).toBeVisible();
      release();
      await expect.poll(() => reached).toEqual([providerUrl]);
      expect(starts).toHaveLength(2);
      expect(starts[0]!.headers['x-passflow-anti-bot']).toBeUndefined();
      expect(starts[1]!.headers['x-passflow-anti-bot']).toBeTruthy();
      expect(starts[1]!.body).toEqual(starts[0]!.body);
    });

    test('a second refusal shows the anti-bot message on the form', async ({ page }) => {
      await routeSettings(page, { challenge: true });
      const { reached } = await routeDestinations(page);
      const starts = await answerPosts(page, startPath, [
        forcedRefusal(startPath),
        forcedRefusal(startPath, 'error.api.anti_bot.failed'),
      ]);
      const release = await holdBuiltinChallenge(page);
      release();

      await page.goto(`http://localhost:5173/web/${flow}`);
      await page.getByRole('button', { name: /google/i }).click();

      await expect(page.getByText(antiBotCopy, { exact: true })).toBeVisible();
      expect(starts).toHaveLength(2);
      expect(reached).toEqual([]);
      await expect(page.getByRole('button', { name: /google/i })).toBeEnabled();
      await expect(status(page)).toHaveCount(0);
    });

    test('without attack_protection.challenge the start stays a GET navigation', async ({ page }) => {
      await routeSettings(page);
      const { getStarts } = await routeDestinations(page);
      const starts = await answerPosts(page, startPath, [{ json: { auth_url: providerUrl } }]);

      await page.goto(`http://localhost:5173/web/${flow}`);
      await page.getByRole('button', { name: /google/i }).click();

      await expect.poll(() => getStarts.length).toBe(1);
      expect(new URL(getStarts[0]!).pathname).toBe(startPath);
      expect(starts).toEqual([]);
    });
  });
}

test.describe('the SSO connection start', () => {
  const startPath = '/auth/federated/start/conn_okta-1';

  const openSso = async (page: Page) => {
    await page.goto('http://localhost:5173/web/signin');
    await page.getByRole('button', { name: 'Sign In with SSO', exact: true }).click();
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill('ada@acme.example');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
  };

  test.beforeEach(async ({ page }) => {
    await answerPosts(page, '/auth/enterprise/resolve', [{ json: { available: true, connections: [okta] } }]);
  });

  test('a forced built-in check shows "Checking your browser…", resends once and goes to the provider', async ({ page }) => {
    await routeSettings(page, { challenge: true });
    const { reached } = await routeDestinations(page);
    const starts = await answerPosts(page, startPath, [forcedRefusal(startPath), { json: { auth_url: providerUrl } }]);
    const release = await holdBuiltinChallenge(page);

    await openSso(page);

    await expect(status(page)).toBeVisible();
    release();
    await expect.poll(() => reached).toEqual([providerUrl]);
    expect(starts).toHaveLength(2);
    expect(starts[0]!.headers['x-passflow-anti-bot']).toBeUndefined();
    expect(starts[1]!.headers['x-passflow-anti-bot']).toBeTruthy();
    expect((starts[0]!.body as { login_hint?: string }).login_hint).toBe('ada@acme.example');
  });

  test('a second refusal shows the anti-bot message in the SSO step', async ({ page }) => {
    await routeSettings(page, { challenge: true });
    const { reached } = await routeDestinations(page);
    const starts = await answerPosts(page, startPath, [
      forcedRefusal(startPath),
      forcedRefusal(startPath, 'error.api.anti_bot.failed'),
    ]);
    const release = await holdBuiltinChallenge(page);
    release();

    await openSso(page);

    await expect(page.getByRole('alert')).toHaveText(antiBotCopy);
    await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toBeEnabled();
    expect(starts).toHaveLength(2);
    expect(reached).toEqual([]);
  });

  test('without attack_protection.challenge the start stays a GET navigation', async ({ page }) => {
    await routeSettings(page);
    const { getStarts } = await routeDestinations(page);
    const starts = await answerPosts(page, startPath, [{ json: { auth_url: providerUrl } }]);

    await openSso(page);

    await expect.poll(() => getStarts.length).toBe(1);
    expect(new URL(getStarts[0]!).pathname).toBe(startPath);
    expect(starts).toEqual([]);
  });
});
