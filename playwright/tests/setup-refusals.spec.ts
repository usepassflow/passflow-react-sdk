import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import {
  active,
  appId,
  button,
  expectSetup,
  installApp,
  openApp,
  setCookies,
  settled,
  setupIds,
  setupStatus,
  setupText,
  startSession,
} from './cookie-app.helpers';
import {
  appOrigin,
  codeInput,
  codeStep,
  endpointFor,
  jwt,
  password,
  setupEmailFlow,
  submitCredentials,
  tokens,
} from './email-verification.helpers';
import { checkPath, submit } from './hosted-page.helpers';
import { setupPasswordless } from './passwordless-approval.helpers';
import { err, mockRoute } from './push-runtime.helpers';

const target = 'https://return.example.test/done';

// The API supplies an id, not the display text.
for (const id of setupIds) {
  const refusal = () => err(setupStatus(id), id);
  for (const flow of ['signin', 'signup'] as const) {
    test(`${flow} explains the configuration problem without offering retry for ${id}`, async ({ page }) => {
      await setupEmailFlow(page);
      const attempts = await mockRoute(page, endpointFor(flow), 'POST', refusal);
      await submitCredentials(page, flow);
      await expectSetup(page);
      await expect(page).toHaveURL(`/web/${flow}`);
      expect(attempts).toHaveLength(1);
    });
  }

  test(`saving a new password explains the configuration problem without retry for ${id}`, async ({ page }) => {
    await setupEmailFlow(page);
    const changes = await mockRoute(page, '/auth/password/change', 'POST', refusal);
    await page.goto(`/web/password/reset?token=${jwt({ type: 'password_reset' })}`);
    await page.getByLabel('New password', { exact: true }).fill(password);
    await button(page, 'Save new password').click();
    await expectSetup(page);
    expect(changes).toHaveLength(1);
  });

  test(`checking the emailed code explains the configuration problem without retry for ${id}`, async ({ page }) => {
    await setupEmailFlow(page);
    await mockRoute(page, '/auth/login', 'POST', () => ({ json: codeStep() }));
    const checks = await mockRoute(page, '/auth/validate', 'POST', refusal);
    await submitCredentials(page, 'signin');
    await codeInput(page).fill('123456');
    await expectSetup(page);
    expect(checks).toHaveLength(1);
  });

  test(`settings refusal ${id} shows the general error with Go back, not Try again`, async ({ page }) => {
    await setupEmailFlow(page);
    await mockRoute(page, '/app/settings', 'GET', refusal);
    await page.goto('/web/signin');
    await expectSetup(page);
    await expect(button(page, 'Go back')).toBeEnabled();
    await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  });

  test(`a refused return address check ends sign-in with setup text and no button for ${id}`, async ({ page }) => {
    await setupPasswordless(page, { pkce: false });
    await mockRoute(page, '/auth/login', 'POST', () => ({ json: tokens() }));
    const checks = await mockRoute(page, checkPath, 'POST', refusal);
    await page.route(`${target}**`, (route) => route.fulfill({ body: 'Unexpected departure' }));
    const query = new URLSearchParams({ appid: appId, redirectto: target });
    await page.goto(`/hosted/signin?${query}`);
    await submit(page);
    await expectSetup(page);
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page).toHaveURL((url) => url.origin === appOrigin && url.pathname === '/hosted/signin');
    expect(checks.map((r) => r.postDataJSON().redirect_url)).toEqual([target]);
  });

  test(`a custom sign-in cannot leave when its first delivery settings read returns ${id}`, async ({ page }) => {
    // An app adopting credentials has not needed to read settings to sign in.
    await installApp(page, { json: true });
    const reads = await mockRoute(page, '/app/settings', 'GET', refusal);
    const visits: string[] = [];
    await page.route(`${target}**`, (route) => {
      visits.push(route.request().url());
      return route.fulfill({ body: 'Unexpected departure' });
    });
    await openApp(page, 'ending', {}, target);
    await expect(page.getByText('Ending: none')).toBeVisible();
    const before = reads.length;
    await button(page, 'Finish custom sign-in').click();
    await expect(page.getByText('Ending: setup', { exact: true })).toBeVisible();
    expect(reads.length).toBeGreaterThan(before);
    expect(visits).toEqual([]);
    await expect(page).toHaveURL('/cookie-app/ending/signin');
  });
}

async function protectedPage(page: Page, view: 'handler' | 'step', challenge: object, header?: string) {
  await installApp(page);
  await setCookies(page);
  const headers: Record<string, string> = header
    ? { 'WWW-Authenticate': header, 'Access-Control-Expose-Headers': 'WWW-Authenticate' }
    : {};
  const calls = await mockRoute(page, '/api/protected', 'GET', () => ({ status: 403, json: challenge, headers }));
  await openApp(page, view);
  await startSession(page);
  await button(page, 'Load protected').click();
  return calls;
}

const fresh = { error: 'upgrade_required', available_factors: [], sign_in_required: true };
test('without a sign-in route, a cookie step-up explains setup in the dialog without a retry', async ({ page }) => {
  const calls = await protectedPage(page, 'step', fresh);
  await expect(page.getByTestId('upgrade-dialog').getByText(setupText, { exact: true })).toBeVisible();
  await expectSetup(page);
  await expect(page).toHaveURL('/cookie-app/step/signin');
  expect(calls).toHaveLength(1);
});

test('an app with its own sign-in handler opens that page when the step-up needs a fresh sign-in', async ({ page }) => {
  await page.route(`${appOrigin}/app-login`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>App login</h1>' }),
  );
  const calls = await protectedPage(page, 'handler', fresh);
  await expect(page.getByRole('heading', { name: 'App login' })).toBeVisible();
  expect(calls).toHaveLength(1);
});

test('a refused cloud sign-in reports an auth-redirect error only to the app', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installApp(page);
  await openApp(page, 'cloud');
  await button(page, 'Open hosted sign-in').click();
  await expect(page.getByText('Events: error:auth-redirect', { exact: true })).toBeVisible();
  await settled(page);
  await expect(page).toHaveURL('/cookie-app/cloud/signin');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText(setupText)).toHaveCount(0);
  expect(errors).toEqual([]);
});

// The header does not override the server's explicit empty factor list.
test('a level two request no factor can answer explains why and offers no factor', async ({ page }) => {
  const calls = await protectedPage(
    page,
    'step',
    { error: 'upgrade_required', acr_values: '2', available_factors: [], sign_in_required: false },
    'Bearer error="insufficient_user_authentication", acr_values="2"',
  );
  const dialog = page.getByTestId('upgrade-dialog');
  await expect(dialog.getByText("Extra security isn't set up", { exact: true })).toBeVisible();
  await expect(
    dialog.getByText(
      "This action needs a security level that isn't set up for this account. Add a passkey on this device, or contact customer support.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(dialog.getByTestId(/^upgrade-dialog-factor-/)).toHaveCount(0);
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await expect(dialog.getByTestId('upgrade-dialog-alternatives')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(active(page)).toBeVisible();
  expect(calls).toHaveLength(1);
});
