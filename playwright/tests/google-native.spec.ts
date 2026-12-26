import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, codeInput, codeStep, errorBody, jwt, password, successUrl, tokens } from './email-verification.helpers';
import { complete, fallback, key, openForm, setupNative, start, waitForNativeReady } from './google-native.helpers';
import settings from './responses/app-settings-google-native.json';

const google = (page: Page) => page.getByRole('button', { name: /^google$/i });
const success = (page: Page) => expect(page).toHaveURL((url) => url.href.startsWith(successUrl));
const message = 'This sign-in expired. Please start again.';

for (const form of ['signin', 'signup'] as const) {
  test(`REQ-1 REQ-2 REQ-6 ${form}: click signs in without a provider redirect`, async ({ page }) => {
    const h = await setupNative(page, { returning: form === 'signup' });
    await openForm(page, `/web/${form}`);
    expect(h.calls).toEqual([]);
    expect(h.count(start)).toBe(0);
    await google(page).click();
    await success(page);
    expect(h.calls).toMatchObject([
      {
        mode: 'active',
        mediation: 'required',
        configURL: settings.google.fedcm_active_config_url,
      },
    ]);
    expect(h.count(start)).toBe(1);
    expect(h.count(complete)).toBe(1);
    expect(h.count(fallback)).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('access'))).toBe(tokens().access_token);
    expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe('google');
  });
}
test('native: the second click after a dismissal opens the picker again', async ({ page }) => {
  const h = await setupNative(page, { behaviour: 'network-error' });
  await openForm(page);
  const before = page.url();
  for (const clicks of [1, 2]) {
    await google(page).click();
    await expect.poll(() => h.calls.length).toBe(clicks);
    await expect(google(page)).toBeEnabled();
    // Also waits two frames, in which a wrong redirect would have left.
    await waitForNativeReady(page);
    expect(page.url()).toBe(before);
    expect(h.count(fallback)).toBe(0);
  }
  expect(h.calls).toMatchObject([{ mode: 'active' }, { mode: 'active' }]);
  expect(h.count(complete)).toBe(0);
});
test('native-then-redirect: a dismissal stays on the form, the second click redirects', async ({ page }) => {
  const h = await setupNative(page, { behaviour: 'network-error' });
  await openForm(page, '/google-native-then-redirect/signin');
  const before = page.url();
  await google(page).click();
  await expect.poll(() => h.calls.length).toBe(1);
  await expect(google(page)).toBeEnabled();
  expect(page.url()).toBe(before);
  expect(h.count(fallback)).toBe(0);
  expect(h.count(complete)).toBe(0);
  await google(page).click();
  await expect(page).toHaveURL((url) => url.pathname === fallback);
  expect(h.calls).toHaveLength(1);
  expect(h.count(start)).toBe(1);
  expect(h.count(fallback)).toBe(1);
});
test('redirect: nothing opens for a returning user, the first click redirects', async ({ page }) => {
  const h = await setupNative(page, { returning: true });
  await openForm(page, '/google-redirect/signin', false);
  expect(await page.evaluate(() => 'IdentityCredential' in window)).toBe(true);
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe('google');
  expect(h.calls).toEqual([]);
  expect(h.count(fallback)).toBe(0);
  await google(page).click();
  await expect(page).toHaveURL((url) => url.pathname === fallback);
  expect(h.calls).toEqual([]);
  expect(h.count(start)).toBe(0);
  expect(h.count(complete)).toBe(0);
  expect(h.count(fallback)).toBe(1);
});
for (const stage of ['start', 'complete'] as const) {
  test(`REQ-1 REQ-9 refused native ${stage} shows an alert without redirect`, async ({ page }) => {
    const h = await setupNative(page, { onlyGoogle: stage === 'complete' });
    const path = stage === 'complete' ? complete : start;
    await page.route(`**${path}`, (r) =>
      r.fulfill({ status: 403, json: errorBody('error.federated.native.start_again', message, 403, path) }),
    );
    await openForm(page);
    const before = page.url();
    await google(page).click();
    await expect(page.getByRole('alert')).toContainText(message);
    expect(page.url()).toBe(before);
    expect(h.count(start)).toBe(1);
    expect(h.count(complete)).toBe(Number(stage === 'complete'));
    expect(h.calls).toHaveLength(Number(stage === 'complete'));
    expect(h.count(fallback)).toBe(0);
  });
}
test('REQ-5 no IdentityCredential: first click redirects', async ({ page }) => {
  const h = await setupNative(page, { unsupported: true });
  await openForm(page, '/web/signin', false);
  expect(await page.evaluate(() => 'IdentityCredential' in window)).toBe(false);
  await google(page).click();
  await expect(page).toHaveURL((url) => url.pathname === fallback);
  expect(h.count(start)).toBe(0);
  expect(h.count(complete)).toBe(0);
  expect(h.count(fallback)).toBe(1);
});
test('REQ-2 native completion owing a second factor opens verification', async ({ page }) => {
  const h = await setupNative(page);
  await page.route(`**${complete}`, (r) =>
    r.fulfill({ json: { tfa_token: jwt({ type: 'tfa', challenge_id: 'factor' }), requires_2fa: true } }),
  );
  await openForm(page);
  await google(page).click();
  await expect(page).toHaveURL((url) => url.pathname === '/web/two-factor-verify');
  expect(h.count(fallback)).toBe(0);
});
for (const action of ['password', 'facebook'] as const) {
  test(`REQ-2 REQ-3 REQ-4 page open: ${action} cancels the passive picker before the token`, async ({ page }) => {
    const h = await setupNative(page, {
      behaviour: 'hold',
      returning: true,
      facebook: action === 'facebook',
      passwordMode: true,
    });
    await page.route('**/auth/login', (r) => r.fulfill({ json: tokens() }));
    await openForm(page);
    await expect
      .poll(() => h.calls)
      .toMatchObject([
        {
          mode: 'passive',
          mediation: 'required',
          configURL: settings.google.fedcm_passive_config_url,
        },
      ]);
    if (action === 'password') {
      await page.getByLabel('Email', { exact: true }).fill('user@example.test');
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByRole('button', { name: /^sign in$/i }).click();
      await success(page);
      expect(h.count('/auth/login')).toBe(1);
      expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe('other');
    } else {
      await page.getByRole('button', { name: /facebook/i }).click();
      await expect(page).toHaveURL((url) => url.pathname === '/auth/federated/start/facebook');
    }
    expect(h.aborts).toHaveLength(1);
    expect(h.calls).toHaveLength(1);
    expect(h.count(complete)).toBe(0);
    expect(h.count(fallback)).toBe(0);
  });
}
test('REQ-2 REQ-4 page open: a token locks the controls until completion signs the user in', async ({ page }) => {
  const h = await setupNative(page, { returning: true, facebook: true, passwordMode: true });
  let release!: () => void;
  const held = new Promise<void>((yes) => {
    release = yes;
  });
  await page.route(`**${complete}`, async (r) => {
    await held;
    await r.fulfill({ json: tokens() });
  });
  try {
    await openForm(page);
    await expect.poll(() => h.count(complete)).toBe(1);
    await expect(google(page)).toHaveAttribute('aria-busy', 'true');
    await expect(google(page)).toBeDisabled();
    await expect(page.getByRole('button', { name: /facebook/i })).toBeDisabled();
    await expect(page.getByLabel('Email', { exact: true })).toBeDisabled();
    await expect(page.getByLabel('Password', { exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: /^sign in$/i })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sign In with a Passkey' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Show password' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Use phone' })).toBeDisabled();
    await expect(page.getByRole('link', { name: 'Sign Up' })).toHaveAttribute('aria-disabled', 'true');
    expect(h.calls).toMatchObject([{ mode: 'passive', mediation: 'required' }]);
    expect(new URL(page.url()).origin).toBe(appOrigin);
  } finally {
    release();
  }
  await success(page);
  expect(h.count(fallback)).toBe(0);
});

for (const mode of ['active', 'passive'] as const) {
  test(`REQ-2 the same email-code answer from ${mode} opens verification without signing in`, async ({ page }) => {
    const h = await setupNative(page, { returning: mode === 'passive' });
    await page.route(`**${complete}`, (route) => route.fulfill({ json: codeStep() }));
    await openForm(page);
    if (mode === 'active') await google(page).click();
    await expect(codeInput(page)).toBeVisible();
    expect(h.calls).toMatchObject([{ mode, mediation: 'required' }]);
    expect(h.count(fallback)).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('access'))).toBeNull();
  });
}
