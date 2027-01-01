import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, errorBody, jwt } from './email-verification.helpers';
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

test.describe('recovery codes after the first passkey', () => {
  const codes = ['A1B2-C3D4', 'E5F6-G7H8'];
  const offer = (page: Page) => page.getByRole('heading', { name: 'Save your recovery codes', exact: true });
  const add = (page: Page) => page.getByRole('button', { name: 'Create a Passkey', exact: true });

  const key = (name: string) => ({
    id: name, name, enrolled_at: '2026-12-01T10:00:00Z', last_auth_at: '2026-12-02T10:00:00Z',
  });

  const open = async (page: Page, { methods = ['recovery_code'], held = 0, codesLeft = 0, stepUp = false } = {}) => {
    await setupKeyApp(page, 'off');
    await page.route('**/app/settings', (route) => route.fulfill({
      json: { ...appSettings, security_keys: 'off', ...(methods.length ? { recovery: { methods } } : {}) },
    }));
    await page.addInitScript(({ access, refresh, id }) => {
      localStorage.setItem('access', access);
      localStorage.setItem('refresh', refresh);
      localStorage.setItem('id_token', id);
    }, {
      access: jwt({ type: 'access', aud: ['test_app_id'], email: 'owner@example.com', acr: '1' }),
      refresh: jwt({ type: 'refresh' }),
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
      json: { enabled: false, policy: 'optional', recovery_codes_remaining: codesLeft },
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
      'If you lose your passkey, one of these codes helps you get back in. Each works once.', { exact: true },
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
      // The offer comes only after this read, so wait for it where the page makes one.
      if ('codesLeft' in options) await expect.poll(() => status.length).toBe(1);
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
});
