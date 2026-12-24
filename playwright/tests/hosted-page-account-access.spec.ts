import type { Request } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, jwt, password } from './email-verification.helpers';
import { installEnrollmentBoundary, onState } from './enrollment-contract.helpers';
import {
  account, address, methodKey, pageApp, root, signedIn, signedOut, submitPassword, test,
} from './hosted-page-account.helpers';
import { exchangePath, expectSignedIn } from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { setupPasswordless } from './passwordless-approval.helpers';
import { mockRoute } from './push-runtime.helpers';

// REQ-logout
test('Sign out follows the server to another origin without a second logout', async ({ page }) => {
  await account(page);
  const destination = 'https://identity.example.test/leave?state=opaque';
  const info = await mockRoute(page, '/oidc/end_session/info', 'GET', () => ({
    json: { app_name: 'Portal', csrf_token: 'one-use' },
  }));
  const ends = await mockRoute(page, '/oidc/end_session', 'POST', () => ({ json: { redirect_url: destination } }));
  const logouts: string[] = [];
  await page.route((url) => url.pathname === '/user/logout', (route) => {
    logouts.push(route.request().url());
    return route.fulfill({ status: 204 });
  });
  await page.route('https://identity.example.test/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Signed out</h1>' }),
  );
  await page.goto(address('signout', { client_id: 'portal', state: 'opaque' }));
  await expect(page.getByRole('heading', { name: 'Sign out of Portal?' })).toBeVisible();
  expect(info.length).toBeGreaterThan(0);
  expect(ends).toHaveLength(0);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Signed out' })).toBeVisible();
  await expect(page).toHaveURL(destination);
  expect(ends).toHaveLength(1);
  expect(new URLSearchParams(ends[0]?.postData() ?? '').get('csrf_token')).toBe('one-use');
  expect(logouts).toEqual([]);
});

// REQ-reset
test('The reset grant is a bearer only for the password change', async ({ page }) => {
  const api = await account(page, signedOut);
  const token = jwt({ type: 'password_reset' });
  const path = '/auth/password/change';
  const requests: Request[] = [];
  page.on('request', (request) => requests.push(request));
  const changes = await mockRoute(page, path, 'POST', () => {
    api.state.answer = signedIn();
    return { json: { hosted_session: true } };
  });
  await page.goto(address('password/reset', { token }));
  await expect(page.getByRole('heading', { name: 'Reset password' })).toBeVisible();
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Save new password', exact: true }).click();

  await expect(page.getByTestId('signed-in')).toBeVisible();
  await waitForRequestsSoFar(page);
  expect(changes).toHaveLength(1);
  expect(api.reads.length).toBeGreaterThan(0);
  for (const request of requests) {
    const header = await request.headerValue('authorization');
    if (new URL(request.url()).pathname === path) expect(header).toBe('Bearer ' + token);
    else expect(header ?? '', request.url()).not.toContain(token);
  }
});

// REQ-storage
test('The last method survives a password sign-in without other browser data', async ({ page, writes }) => {
  const api = await account(page, signedOut);
  const name = 'passflow_last_method_' + pageApp;
  await page.context().addCookies([{ name, value: 'google', url: appOrigin + '/' }]);
  await mockRoute(page, '/auth/login', 'POST', () => {
    api.state.answer = signedIn();
    return { json: { hosted_session: true, sign_in_method: 'password' } };
  });
  await page.goto(address('signin'));
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect.poll(() => writes.filter((w) => w.key === methodKey).map((w) => w.method)).toContain('google');
  expect((await page.context().cookies()).some((cookie) => cookie.name === name)).toBe(false);

  await submitPassword(page);
  await expect(page.getByTestId('signed-in')).toBeVisible();
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), methodKey)).toBe('other');
  await page.reload();
  await expect(page.getByTestId('signed-in')).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), methodKey)).toBe('other');
});

test('Coming back from Google stores only what the page may keep', async ({ page, writes }) => {
  const api = await account(page, signedOut);
  await setupPasswordless(page, { pkce: true });
  const verifier = 'landing-' + 'v'.repeat(48);
  // Seed from an already loaded page so the write observer is installed first.
  await page.goto(address('signin', { prompt: 'login' }));
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await page.evaluate((verifier) => {
    sessionStorage.setItem('passflow_federated_pkce', JSON.stringify({
      verifier, scopes: ['openid'], expiresAt: Date.now() + 600_000,
    }));
  }, verifier);
  const exchanges = await mockRoute(page, exchangePath, 'POST', () => {
    api.state.answer = signedIn();
    return { json: { hosted_session: true, sign_in_method: 'google' } };
  });
  await page.goto(address('signin', { code: 'returned-code', user_state: 'state' }));
  await expectSignedIn(page);
  expect(exchanges).toHaveLength(1);
  expect(exchanges[0]?.postDataJSON()).toMatchObject({ authz_code: 'returned-code' });
  expect(exchanges[0]?.postData()).toContain(verifier);
  expect(writes).toContainEqual(expect.objectContaining({ area: 'tab', key: 'passflow_federated_pkce' }));
});

// REQ-storage
test('Losing a second factor and leaving empty setup write no pending credentials or counters', async ({ page }) => {
  const api = await account(page, signedOut);
  await installEnrollmentBoundary(page);
  await onState(page, (route) => route.fulfill({ json: { enrollment: 'verify', totp_digits: 6 } }));
  await page.goto(address('signin'));
  await submitPassword(page);
  await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === '/cookie-login/two-factor-verify');

  api.state.answer = signedIn('person-two');
  await page.reload();
  const form = () =>
    expect(page).toHaveURL(
      (url) => url.origin + url.pathname === root + '/signin' && url.searchParams.get('prompt') === 'login',
      { timeout: 20_000 },
    );
  await form();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await page.goto(address('two-factor-setup'));
  await form();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
});
