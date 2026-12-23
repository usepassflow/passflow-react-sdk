import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { requestFixture, requestId, rights, tenantId } from '../../src/test/bank-lock-fixtures';
import { button, dialog, requestPath, requestRegion, requestsPath, stepUpReply, submitTotp } from './bank-lock.helpers';
import {
  account, accountApp, address, expectForcedForm, expectHeaders, infoPath, pageApp,
  signedIn, signedOut, submitPassword, test, upgradePath,
} from './hosted-page-account.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { type Answer, mockRoute } from './push-runtime.helpers';
import { registeredMethod, registeredMethods, stubRegisteredMethods } from './upgrade-held-factors.helpers';

const bank = address('bank-lock', { tenant_id: tenantId, request_id: requestId });
const vetoPath = requestPath + '/veto';
const challenge = (status: 401 | 403) => stepUpReply(status, 'error.banklock.veto.step_up_required');
const verified = { status: 204 };

async function veto(
  page: Page,
  first: Answer,
  afterCode: (attempt: number) => Answer = () => verified,
  method: 'totp' | 'passkey' = 'totp',
) {
  const api = await account(page);
  const pending = requestFixture({ state: 'waiting', viewer: rights({ can_veto: true }) });
  await mockRoute(page, requestPath, 'GET', () => ({ json: pending }));
  await mockRoute(page, requestsPath, 'GET', () => ({ json: { requests: [], next_cursor: null } }));
  const methods = await stubRegisteredMethods(page, registeredMethods(registeredMethod(method)));
  const events: string[] = [];
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname;
    if (path === vetoPath || path === upgradePath || path === infoPath) events.push(path);
  });
  const attempts = await mockRoute(page, vetoPath, 'POST', (_, index) => {
    if (index === 0) {
      if (first === signedOut) api.state.answer = signedOut;
      return first;
    }
    return { json: requestFixture({ state: 'vetoed', vetoes: [{ user_id: 'person-one', at: '2026-12-06T10:00:00Z' }] }) };
  });
  const commits = await mockRoute(page, upgradePath, 'POST', (_, index) => {
    const result = afterCode(index);
    if (result.status === 204) api.state.answer = signedIn('person-one', '2');
    if (result === signedOut) api.state.answer = signedOut;
    return result;
  });
  await page.goto(bank);
  const region = requestRegion(page);
  await button(region, 'Veto').click();
  const confirmation = region.getByRole('group', { name: 'Veto this change? It will never run.' });
  await button(confirmation, 'Veto').click();
  return { ...api, methods, attempts, commits, events };
}

async function expectCode(page: Page) {
  await expect(dialog(page)).toHaveCount(1);
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toBeVisible();
  await expect(dialog(page).getByTestId('upgrade-dialog-alternatives')).toHaveCount(0);
}

// REQ-challenge
for (const status of [401, 403] as const) {
  test(`A ${status} challenge repeats the veto once after verification`, async ({ page }) => {
    const api = await veto(page, challenge(status));
    await expectCode(page);
    expect(api.attempts).toHaveLength(1);
    expect(api.methods).toHaveLength(1);

    await submitTotp(page);
    await expect(requestRegion(page).getByRole('status')).toHaveText('Vetoed.');
    await expect(dialog(page)).toBeHidden();
    await waitForRequestsSoFar(page);
    expect(api.commits).toHaveLength(1);
    for (const commit of api.commits) expectHeaders(commit, accountApp);
    expect(api.attempts.map((r) => r.postDataJSON())).toEqual([{}, {}]);
    expect(api.events.slice(api.events.indexOf(vetoPath))).toEqual([vetoPath, upgradePath, infoPath, vetoPath]);
    expect(api.documents).toHaveLength(0);
  });
}

// REQ-challenge
test('Only a held passkey is offered', async ({ page }) => {
  const api = await veto(page, challenge(403), undefined, 'passkey');
  await expect(button(dialog(page), 'Verify')).toBeEnabled();
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toHaveCount(0);
  await expect(dialog(page).getByTestId('upgrade-dialog-alternatives')).toHaveCount(0);
  await expect(dialog(page).getByRole('button', { name: /authenticator|recovery|email|sms/i })).toHaveCount(0);
  expect(api.methods).toHaveLength(1);
  expect(api.attempts).toHaveLength(1);
});

// REQ-change
test('A different account after verification stops the veto', async ({ page }) => {
  const api = await veto(page, challenge(403));
  await expectCode(page);
  await page.route('**/auth/session/info', (route) => route.fulfill(signedIn('person-two', '2')));

  await submitTotp(page);
  await expect(dialog(page)).toBeHidden();
  await expect(requestRegion(page).getByRole('alert')).toBeVisible();
  await expect(requestRegion(page).getByText('Vetoed.', { exact: true })).toHaveCount(0);
  await waitForRequestsSoFar(page);
  expect(api.events.slice(api.events.indexOf(vetoPath))).toEqual([vetoPath, upgradePath, infoPath]);
  expect(api.documents).toHaveLength(0);
});

// REQ-change
test('A wrong code keeps verification open for another attempt', async ({ page }) => {
  const wrongAnswer = {
    status: 401,
    json: { error: { id: 'error.api.request.2fa_code.invalid', message: 'Wrong code. Try again.' } },
  };
  const api = await veto(page, challenge(401), (i) => (i === 0 ? wrongAnswer : verified));
  await expectCode(page);
  const field = dialog(page).getByTestId('upgrade-dialog-code');
  await field.fill('111111');
  await button(dialog(page), 'Verify').click();
  await expect(dialog(page).getByText('Wrong code. Try again.', { exact: true })).toBeVisible();
  await expect(field).toBeEditable();
  expect(api.commits).toHaveLength(1);
  expect(api.attempts).toHaveLength(1);

  await submitTotp(page);
  await expect(requestRegion(page).getByRole('status')).toHaveText('Vetoed.');
  expect(api.commits).toHaveLength(2);
  expect(api.attempts).toHaveLength(2);
  expect(api.documents).toHaveLength(0);
});

// REQ-expired
for (const during of [false, true]) {
  test(`An expired sign-in ${during ? 'during' : 'before'} verification opens the form once`, async ({ page }) => {
    const api = await veto(page, during ? challenge(403) : signedOut, () => signedOut);
    if (during) {
      await expectCode(page);
      await submitTotp(page);
    }
    await expectForcedForm(page, api.documents, bank);
    await expect(dialog(page)).toHaveCount(0);
    expect(api.commits).toHaveLength(during ? 1 : 0);
    expect(api.attempts).toHaveLength(1);
  });
}

// REQ-expired
test('An expired sign-in on the form does not reload it', async ({ page }) => {
  const api = await account(page);
  const logins = await mockRoute(page, '/auth/login', 'POST', () => signedOut);
  const url = address('signin', { prompt: 'login' });
  const read = page.waitForResponse((response) => new URL(response.url()).pathname === infoPath);
  await page.goto(url);
  await (await read).finished();
  await submitPassword(page);

  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toBeEditable();
  await waitForRequestsSoFar(page);
  await expect(page).toHaveURL(url);
  expect(api.documents).toHaveLength(1);
  expect(logins).toHaveLength(1);
});

// REQ-parent REQ-challenge
test('The parent chooses the factors and gets one code after verification', async ({ page }) => {
  const api = await account(page);
  const methods = await stubRegisteredMethods(page, registeredMethods(registeredMethod('passkey')));
  const callback = 'https://return.example.test/callback';
  const destination = callback + '?code=issued-code&state=initial';
  await mockRoute(page, '/oidc/requests/request-a', 'GET', () => ({
    json: { request_id: 'request-a', app_name: 'Portal', redirect_uri: callback, state: 'initial' },
  }));
  const exchanges = await mockRoute(page, '/auth/session/exchange', 'POST', (_, index) => index === 0 ? {
    status: 403,
    json: {
      error: 'upgrade_required', acr_values: '2', available_factors: ['totp', 'recovery_codes'],
      totp_digits: 6, sign_in_required: false,
    },
  } : { json: { redirect_url: destination } });
  const commits = await mockRoute(page, upgradePath, 'POST', () => verified);
  await page.route(callback + '**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Returned</h1>' }));

  await page.goto(address('signin', { parent_challenge_id: 'request-a' }));
  const prompt = dialog(page);
  await prompt.getByTestId('upgrade-dialog-alternatives').click();
  await expect(prompt.getByTestId(/^upgrade-dialog-factor-/)).toHaveCount(2);
  await expect(prompt.getByTestId('upgrade-dialog-factor-totp')).toBeVisible();
  await expect(prompt.getByTestId('upgrade-dialog-factor-recovery_codes')).toBeVisible();
  expect(exchanges).toHaveLength(1);
  await prompt.getByTestId('upgrade-dialog-code').fill('123456');

  await expect(page.getByRole('heading', { name: 'Returned' })).toBeVisible();
  await expect(page).toHaveURL(destination);
  expect(methods).toHaveLength(0);
  expect(api.reads).toHaveLength(0);
  expect(exchanges).toHaveLength(2);
  expect(commits).toHaveLength(1);
  for (const commit of commits) expectHeaders(commit, pageApp);
});
