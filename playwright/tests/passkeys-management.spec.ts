import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, errorBody, jwt } from './email-verification.helpers';
import { installServerKeys, signedJwt } from './hosted-landing.helpers';
import { mockRoute } from './push-runtime.helpers';
import appSettings from './responses/app-settings.json';
import { mailbox, setupKeyApp, stubKeyBrowser } from './security-keys.helpers';
import { passkeyPrompts, publicKeyOptions, stubPasskey } from './two-factor-passkey.helpers';
import { registeredMethod, registeredMethods, stubRegisteredMethods } from './upgrade-held-factors.helpers';

for (const setting of ['off', 'sign_in', 'second_factor', undefined] as const) {
  test(`REQ-3 /passkeys reads and shows Security keys only when allowed: ${setting ?? 'omitted'}`, async ({ page }) => {
    await setupKeyApp(page, setting);
    await page.addInitScript(({ access, refresh, id }) => {
      localStorage.setItem('access', access);
      localStorage.setItem('refresh', refresh);
      localStorage.setItem('id_token', id);
    }, {
      access: jwt({ type: 'access', aud: ['test_app_id'], email: 'owner@example.com' }),
      refresh: jwt({ type: 'refresh' }),
      id: jwt({ type: 'id_token', email: 'owner@example.com' }),
    });
    const reads: string[] = [];
    // Use a refused read as a settled state. The setting, not the result of fetching keys, owns visibility.
    await page.route(/\/user\/(passkey|webauthn)(?:\?.*)?$/, (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === 'GET') reads.push(path);
      return route.fulfill({ status: 403, json: errorBody('error.denied', 'Private server detail', 403, path) });
    });
    await page.goto(appOrigin + '/passkeys');
    const security = page.getByRole('heading', { name: 'Security keys', exact: true });
    if (setting === 'off') {
      await expect(page.getByRole('heading', { name: 'Passkeys', exact: true })).toBeVisible();
      await expect(page.getByRole('alert')).toHaveText('Could not load your keys. Try again later.');
      await expect(security).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Add a Security Key' })).toHaveCount(0);
      expect(reads.some((path) => path.endsWith('/user/webauthn'))).toBe(false);
    } else {
      await expect(page.getByRole('heading', { name: 'Passkeys', exact: true })).toBeVisible();
      await expect(security).toBeVisible();
      await expect(page.getByRole('region', { name: 'Security keys' }).getByRole('alert'))
        .toHaveText('Could not load your keys. Try again later.');
      expect(reads.some((path) => path.endsWith('/user/webauthn'))).toBe(true);
    }
    expect(reads.some((path) => path.endsWith('/user/passkey'))).toBe(true);
  });
}

test('/passkeys hides Security keys when the server has no security key list', async ({ page }) => {
  await setupKeyApp(page, undefined);
  await page.addInitScript(({ access, refresh, id }) => {
    localStorage.setItem('access', access);
    localStorage.setItem('refresh', refresh);
    localStorage.setItem('id_token', id);
  }, {
    access: jwt({ type: 'access', aud: ['test_app_id'], email: 'owner@example.com' }),
    refresh: jwt({ type: 'refresh' }),
    id: jwt({ type: 'id_token', email: 'owner@example.com' }),
  });
  let webauthnRead = false;
  await page.route(/\/user\/passkey(?:\?.*)?$/, (route) => route.fulfill({ json: [] }));
  // An older server has no such route and answers with its router's plain-text 404.
  await page.route(/\/user\/webauthn(?:\?.*)?$/, (route) => {
    webauthnRead = true;
    return route.fulfill({ status: 404, contentType: 'text/plain', body: '404 page not found' });
  });
  await page.goto(appOrigin + '/passkeys');
  await expect(page.getByRole('button', { name: 'Create a Passkey' })).toBeVisible();
  await expect.poll(() => webauthnRead).toBe(true);
  await expect(page.getByRole('heading', { name: 'Security keys', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add a Security Key' })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test.describe('recovery codes', () => {
  const codes = ['A1B2-C3D4', 'E5F6-G7H8'];
  const offer = (page: Page) => page.getByRole('heading', { name: 'Save your recovery codes', exact: true });
  const add = (page: Page) => page.getByRole('button', { name: 'Create a Passkey', exact: true });

  const key = (name: string) => ({
    id: name, name, enrolled_at: '2026-12-01T10:00:00Z', last_auth_at: '2026-12-02T10:00:00Z',
  });

  const open = async (page: Page, {
    methods = ['recovery_code'], held = 0, codesLeft = 0, stepUp = false, hasApp = false, hasRefresh = true, publicClient = true,
    login = { acr: '1' } as Record<string, unknown>,
  } = {}) => {
    await setupKeyApp(page, 'off');
    await page.route('**/app/settings', (route) => route.fulfill({
      json: {
        ...appSettings, security_keys: 'off', public_client: publicClient, pkce_enabled: false,
        ...(methods.length ? { recovery: { methods } } : {}),
      },
    }));
    await page.addInitScript(({ access, refresh, id }) => {
      // Once: a login made later in the test keeps its own tokens.
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('access', access);
      if (refresh) localStorage.setItem('refresh', refresh);
      localStorage.setItem('id_token', id);
    }, {
      access: jwt({ type: 'access', aud: ['test_app_id'], email: 'owner@example.com', ...login }),
      refresh: hasRefresh ? jwt({ type: 'refresh' }) : '',
      id: jwt({ type: 'id_token', email: 'owner@example.com' }),
    });
    await stubKeyBrowser(page, 'signup');
    const keys = Array.from({ length: held }, (_, index) => key(`Key ${index}`));
    await mockRoute(page, '/user/passkey', 'GET', () => ({ json: keys }));
    await mockRoute(page, '/user/passkey/add/start', 'POST', () => ({
      json: {
        challenge_id: 'add-passkey',
        publicKey: {
          challenge: publicKeyOptions.challenge,
          rp: { id: 'localhost', name: 'Test app' }, user: { id: 'AQ', name: mailbox, displayName: 'Mailbox' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }], excludeCredentials: [],
        },
      },
    }));
    await mockRoute(page, '/user/passkey/add/complete', 'POST', () => {
      keys.push(key('New key'));
      return { json: {} };
    });
    const status = await mockRoute(page, '/user/2fa/status', 'GET', () => ({
      json: { enabled: hasApp, policy: 'optional', recovery_codes_remaining: codesLeft },
    }));
    const issued = await mockRoute(page, '/v2/user/2fa/setup/start', 'POST', (_, index) =>
      stepUp && index === 0
        ? {
            status: 403,
            ...{ json: errorBody('error.2fa.recovery_codes.step_up_required', 'Step up', 403, '/v2/user/2fa/setup/start') },
            headers: {
              'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2", max_age=600',
            },
          }
        : { json: { method: 'recovery_codes', confirmed: true, recovery_codes: codes } });
    await page.goto(appOrigin + '/passkeys');
    await expect(add(page)).toBeEnabled();
    return { status, issued };
  };

  test('are offered, shown once, and Continue goes back to the list', async ({ page }) => {
    const { issued } = await open(page);
    await add(page).click();
    await expect(offer(page)).toBeVisible();
    await expect(page.getByText(
      "If you can't log in, one of these codes helps you get back in. Each works once.", { exact: true },
    )).toBeVisible();
    expect(issued).toHaveLength(0);

    await page.getByRole('button', { name: 'Show my codes', exact: true }).click();
    for (const code of codes) await expect(page.getByText(code, { exact: true })).toBeVisible();
    await expect(page.getByText(/authenticator app/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByText('New key', { exact: true })).toBeVisible();
    await expect(offer(page)).toHaveCount(0);
    expect(issued).toHaveLength(1);
  });

  test('Not now goes back to the list and makes no codes', async ({ page }) => {
    const { issued } = await open(page);
    await add(page).click();
    await page.getByRole('button', { name: 'Not now', exact: true }).click();
    await expect(page.getByText('New key', { exact: true })).toBeVisible();
    expect(issued).toHaveLength(0);
  });

  for (const [name, options] of [
    ['after a second passkey', { held: 1 }],
    ['in an app without recovery', { methods: [] as string[] }],
    ['in an app without recovery by a code', { methods: ['email_code'] }],
    ['to a person who has codes left', { codesLeft: 3 }],
  ] as const) {
    test(`are not offered ${name}`, async ({ page }) => {
      const { status } = await open(page, { ...options, methods: [...('methods' in options ? options.methods : ['recovery_code'])] });
      await add(page).click();
      await expect(page.getByText('New key', { exact: true })).toBeVisible();
      // The offer comes only after the second read, so wait for it where the page makes one.
      if ('codesLeft' in options) await expect.poll(() => status.length).toBe(2);
      await expect(offer(page)).toHaveCount(0);
    });
  }

  test('ask for the new passkey once when the login is too weak or too old', async ({ page }) => {
    await stubPasskey(page);
    await stubRegisteredMethods(page, registeredMethods(registeredMethod('passkey')));
    await mockRoute(page, '/auth/upgrade/start', 'POST', () => ({
      json: {
        challenge_id: 'step-up', method: 'passkey', expires_at: '2099-01-01T00:00:00Z',
        webauthn: { ...publicKeyOptions, allowCredentials: [{ id: 'AQ', type: 'public-key' }] },
      },
    }));
    const now = Math.floor(Date.now() / 1000);
    const upgrades = await mockRoute(page, '/auth/refresh', 'POST', () => ({
      json: {
        access_token: jwt({ type: 'access', aud: ['test_app_id'], email: 'owner@example.com', acr: '2', auth_time: now }),
        refresh_token: jwt({ type: 'refresh', iat: now }),
      },
    }));
    const { issued } = await open(page, { stepUp: true });
    await add(page).click();
    await page.getByRole('button', { name: 'Show my codes', exact: true }).click();

    const dialog = page.getByTestId('upgrade-dialog');
    await expect(dialog).toBeVisible();
    const prompts = await passkeyPrompts(page);
    await dialog.getByRole('button', { name: 'Verify', exact: true }).click();
    for (const code of codes) await expect(page.getByText(code, { exact: true })).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect(await passkeyPrompts(page)).toBe((prompts ?? 0) + 1);
    expect(upgrades).toHaveLength(1);
    expect(issued).toHaveLength(2);
  });

  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
  const loginFirst = (page: Page) => page.getByText('You may have to log in again first.', { exact: false });

  test('Get recovery codes is there for a person with a passkey and no codes, also after Not now', async ({ page }) => {
    const { issued } = await open(page, { held: 1 });
    await button(page, 'Get recovery codes').click();
    await expect(offer(page)).toBeVisible();
    await expect(loginFirst(page)).toHaveCount(0);
    await button(page, 'Not now').click();
    await expect(page.getByText('Key 0', { exact: true })).toBeVisible();
    expect(issued).toHaveLength(0);

    await button(page, 'Get recovery codes').click();
    await button(page, 'Show my codes').click();
    for (const code of codes) await expect(page.getByText(code, { exact: true })).toBeVisible();
    await button(page, 'Continue').click();
    await expect(page.getByText('You have 2 recovery codes left.', { exact: true })).toBeVisible();
    await expect(button(page, 'Replace recovery codes')).toBeVisible();
    await expect(button(page, 'Get recovery codes')).toHaveCount(0);
    expect(issued).toHaveLength(1);
  });

  for (const [left, count, warning] of [
    [3, 'You have 3 recovery codes left.', 'You get new codes. The 3 codes you have left stop working at once.'],
    [1, 'You have 1 recovery code left.', 'You get new codes. The code you have left stops working at once.'],
  ] as const) {
    test(`Replace recovery codes says what happens to ${left} left before it asks for new ones`, async ({ page }) => {
      const { issued } = await open(page, { held: 1, codesLeft: left });
      await expect(page.getByText(count, { exact: true })).toBeVisible();
      await button(page, 'Replace recovery codes').click();
      await expect(page.getByRole('heading', { name: 'Replace your recovery codes', exact: true })).toBeVisible();
      await expect(page.getByText(warning, { exact: true })).toBeVisible();
      expect(issued).toHaveLength(0);
      await button(page, 'Replace my codes').click();
      for (const code of codes) await expect(page.getByText(code, { exact: true })).toBeVisible();
      expect(issued).toHaveLength(1);
      expect(issued[0]?.postDataJSON()).toEqual({ method: 'recovery_codes' });
    });
  }

  test('the button reads the codes again: made meanwhile, they are named, and with an authenticator app no page opens', async ({ page }) => {
    await open(page, { held: 1 });
    await expect(button(page, 'Get recovery codes')).toBeVisible();
    const now = { enabled: false, recovery_codes_remaining: 8 };
    await mockRoute(page, '/user/2fa/status', 'GET', () => ({ json: { ...now, policy: 'optional' } }));
    await button(page, 'Get recovery codes').click();
    await expect(page.getByText('You get new codes. The 8 codes you have left stop working at once.', { exact: true })).toBeVisible();
    await button(page, 'Not now').click();

    now.enabled = true;
    await button(page, 'Replace recovery codes').click();
    await expect(page.getByTestId('recovery-codes')).toHaveCount(0);
    await expect(page.getByText('Key 0', { exact: true })).toBeVisible();
  });

  test('without a passkey the section shows only with codes left', async ({ page }) => {
    const { status } = await open(page);
    await expect.poll(() => status.length).toBe(1);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('recovery-codes')).toHaveCount(0);

    await mockRoute(page, '/user/2fa/status', 'GET', () => ({
      json: { enabled: false, policy: 'optional', recovery_codes_remaining: 3 },
    }));
    await page.reload();
    await expect(button(page, 'Replace recovery codes')).toBeVisible();
  });

  for (const [name, options] of [
    ['the app does not take codes', { methods: ['email_code'] }],
    ['the person has an authenticator app', { hasApp: true, codesLeft: 8 }],
    ['a login must come first, the app has a client secret and there is no passkey', {
      held: 0, codesLeft: 3, hasRefresh: false, publicClient: false,
    }],
  ] as const) {
    test(`there is no button when ${name}`, async ({ page }) => {
      const { status } = await open(page, { held: 1, ...options, methods: [...('methods' in options ? options.methods : ['recovery_code'])] });
      if (!('held' in options)) await expect(page.getByText('Key 0', { exact: true })).toBeVisible();
      if (!('methods' in options)) await expect.poll(() => status.length).toBe(1);
      await page.waitForLoadState('networkidle');
      await expect(page.getByTestId('recovery-codes')).toHaveCount(0);
    });
  }

  const logInAgain = 'log out and log in again with your passkey. Then come back to this page within 10 minutes.';
  const secretApp = { held: 1, hasRefresh: false, publicClient: false };

  test('in an app with a client secret the section says to log in again, with no button', async ({ page }) => {
    await open(page, { ...secretApp, codesLeft: 3 });
    const section = page.getByTestId('recovery-codes');
    await expect(section.getByText(`You have 3 recovery codes left. To get new ones, ${logInAgain}`, { exact: true })).toBeVisible();
    await expect(section.getByRole('button')).toHaveCount(0);
  });

  test('in an app with a client secret a press after 10 minutes says to log in again', async ({ page }) => {
    const { issued } = await open(page, { ...secretApp, login: { acr: '2', iat: Math.floor(Date.now() / 1000) } });
    await expect(button(page, 'Get recovery codes')).toBeVisible();
    await page.clock.setFixedTime(Date.now() + 11 * 60_000);
    await button(page, 'Get recovery codes').click();
    const section = page.getByTestId('recovery-codes');
    await expect(section).toContainText(`To get them, ${logInAgain}`);
    await expect(section.getByRole('button')).toHaveCount(0);
    expect(issued).toHaveLength(0);
  });

  test('there is no button when the status cannot be read', async ({ page }) => {
    await open(page, { held: 1 });
    await expect(button(page, 'Get recovery codes')).toBeVisible();
    const refused = await mockRoute(page, '/user/2fa/status', 'GET', () => ({
      status: 500, json: errorBody('error.2fa.storage', 'Storage error', 500, '/user/2fa/status'),
    }));
    await page.reload();
    await expect(page.getByText('Key 0', { exact: true })).toBeVisible();
    await expect.poll(() => refused.length).toBe(1);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('button', { name: /recovery codes/ })).toHaveCount(0);
  });

  test('an authenticator app added in the meantime: the refusal shows, and Not now goes back', async ({ page }) => {
    await open(page, { held: 1 });
    await mockRoute(page, '/v2/user/2fa/setup/start', 'POST', () => ({
      status: 400,
      json: errorBody(
        'error.api.request.2fa.already_enabled', 'Two-factor authentication already enabled.', 400, '/v2/user/2fa/setup/start',
      ),
    }));
    await button(page, 'Get recovery codes').click();
    await button(page, 'Show my codes').click();
    await expect(page.getByRole('alert')).toHaveText("We couldn't make your recovery codes. Try again later.");
    await button(page, 'Not now').click();
    await expect(page.getByText('Key 0', { exact: true })).toBeVisible();
  });

  test('with no refresh token the login opens, comes back to this page, and the button then works at once', async ({ page }) => {
    // The demo shows this app at the address the login comes back to as well, as a real app does.
    await page.addInitScript(() => {
      window.demoPath = '/passkeys';
    });
    await installServerKeys(page);
    await stubRegisteredMethods(page, registeredMethods(registeredMethod('passkey')));
    const starts: URL[] = [];
    // A page stands in for the login and its redirect: Playwright does not route a redirected request.
    await page.route('**/oidc/authorize**', (route) => {
      const start = new URL(route.request().url());
      starts.push(start);
      const query = new URLSearchParams({ code: 'server-code', state: start.searchParams.get('state') ?? '' });
      const back = JSON.stringify(`${start.searchParams.get('redirect_uri')}?${query}`);
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${back})</script>` });
    });
    await page.route('**/oidc/token', (route) => {
      const now = Math.floor(Date.now() / 1000);
      const claims = { aud: ['test_app_id'], email: 'owner@example.com', iat: now, auth_time: now };
      return route.fulfill({
        json: {
          access_token: jwt({ ...claims, type: 'access', acr: '2' }),
          id_token: signedJwt({ ...claims, type: 'id_token', nonce: starts.at(-1)?.searchParams.get('nonce') }),
          token_type: 'Bearer',
          expires_in: 3600,
        },
      });
    });
    const { issued } = await open(page, { held: 1, hasRefresh: false, stepUp: true });
    await button(page, 'Get recovery codes').click();
    await expect(loginFirst(page)).toBeVisible();
    await button(page, 'Show my codes').click();

    await expect.poll(() => starts.length).toBe(1);
    await expect(button(page, 'Get recovery codes')).toBeVisible();
    await expect(page).toHaveURL(`${appOrigin}/passkeys`);
    expect(Object.fromEntries(starts[0]?.searchParams ?? [])).toMatchObject({
      acr_values: '2', max_age: '0', redirect_uri: `${appOrigin}/`,
    });
    await button(page, 'Get recovery codes').click();
    await expect(loginFirst(page)).toHaveCount(0);
    await button(page, 'Show my codes').click();
    for (const code of codes) await expect(page.getByText(code, { exact: true })).toBeVisible();
    expect(starts).toHaveLength(1);
    expect(issued).toHaveLength(2);
  });
});
