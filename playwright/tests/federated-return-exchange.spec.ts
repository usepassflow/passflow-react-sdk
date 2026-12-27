import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import {
  active,
  api,
  button,
  cookieSession,
  expectSetup,
  installApp,
  jsonSession,
  openApp,
  setCookies,
  settled,
  setupIds,
  setupStatus,
} from './cookie-app.helpers';
import { appOrigin } from './email-verification.helpers';
import { exchangePath, expectForm, hold } from './hosted-page.helpers';
import { expiresAt } from './passwordless-approval.helpers';
import { err, mockRoute } from './push-runtime.helpers';
import settings from './responses/app-settings-default.json';

const returned = { code: 'returned-code', user_state: 'state' };
const target = '/account';
const scopes = ['openid', 'email', 'offline', 'phone'];

// Let core prepare the PKCE request in this tab, then simulate the provider's return.
// Neither the storage key nor the format of the verifier record is a test input.
async function start(page: Page, json = false) {
  const defaults = { scopes: ['openid'] };
  await installApp(page, {
    json,
    settings: {
      pkce_enabled: true,
      public_client: true,
      bot_mode: 'bot_friendly',
      auth_strategies: [...settings.auth_strategies, { type: 'fim', strategy: { fim_type: 'google' } }],
      defaults,
    },
  });
  await page.route(`${api}/auth/federated/start/google**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Identity provider</h1>' }),
  );
  await openApp(page, 'start');
  await button(page, 'Continue with Google').click();
  await expect(page.getByRole('heading', { name: 'Identity provider' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('code_challenge')).toBeTruthy();
  // Only the settings that arrive during the exchange contain the new scope.
  defaults.scopes = scopes;
}

for (const id of setupIds) {
  test(`Go back returns to the form after a federated exchange refused with ${id}`, async ({ page }) => {
    await start(page);
    const exchanges = await mockRoute(page, exchangePath, 'POST', () => err(setupStatus(id), id));
    await openApp(page, 'return', returned);
    await expectSetup(page);
    await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
    await button(page, 'Go back').click();
    await expectForm(page);
    await expect(page.getByText('This service is not set up correctly. Contact its administrator.')).toHaveCount(0);
    expect(exchanges.map((req) => req.postDataJSON().authz_code)).toEqual([returned.code]);
  });
}

for (const mode of ['cookie', 'JSON', 'cookie without an ID token'] as const) {
  const unauthenticated = mode === 'cookie without an ID token';
  const result = unauthenticated ? 'stays on the failure screen' : 'opens the account once with the new scopes';
  test(`when settings arrive mid-exchange a ${mode} return ${result}`, async ({ page }) => {
    await start(page, mode === 'JSON');
    const answer =
      mode === 'JSON' ? jsonSession() : { ...cookieSession(), ...(unauthenticated ? { id_token: undefined } : {}) };
    const exchanges = await mockRoute(page, exchangePath, 'POST', () => ({ json: answer }));
    const visits: string[] = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && new URL(frame.url()).pathname === target) visits.push(frame.url());
    });
    const releaseSettings = await hold(page, '/app/settings');
    const releaseExchange = await hold(page, exchangePath);
    try {
      const settingsRead = page.waitForResponse((r) => r.url() === `${api}/app/settings` && r.request().method() === 'GET');
      const sent = page.waitForRequest((r) => r.url() === api + exchangePath && r.method() === 'POST');
      await openApp(page, 'return', returned, target);
      expect((await sent).postDataJSON()).toMatchObject({ authz_code: returned.code });
      await expect(page.getByText('Client 1', { exact: true })).toBeVisible();
      releaseSettings();
      await (await settingsRead).finished();
      await settled(page);
      await expect(page.getByText('Client 1', { exact: true })).toBeVisible();
      await expect(active(page)).toHaveCount(0);
      expect(visits).toEqual([]);
      if (mode !== 'JSON') await setCookies(page);
    } finally {
      releaseSettings();
      releaseExchange();
    }

    if (unauthenticated) {
      await expect(page.getByText('Sign-in failed. Start again.', { exact: true })).toBeVisible();
      await expect(active(page)).toHaveCount(0);
      await settled(page);
      expect(visits).toEqual([]);
    } else {
      await expect(page).toHaveURL(appOrigin + target);
      await expect(active(page)).toBeVisible();
      await expect(page.getByText(/^Scopes: .*phone/)).toBeVisible();
      const next = await mockRoute(page, '/auth/passwordless/start', 'POST', () => ({
        json: { challenge_id: 'next-code', expires_at: expiresAt },
      }));
      await button(page, 'Request another code').click();
      await expect.poll(() => next[0]?.postDataJSON().scopes).toEqual(expect.arrayContaining(scopes));
      await settled(page);
      expect(visits).toEqual([appOrigin + target]);
    }
    expect(exchanges).toHaveLength(1);
  });
}
