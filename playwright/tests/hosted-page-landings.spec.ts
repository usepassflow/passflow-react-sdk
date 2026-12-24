import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, jwt } from './email-verification.helpers';
import { statePath } from './enrollment-contract.helpers';
import {
  address, app, exchangePath, expectFactor, expectForm, expectNoDeparture, expectPrompt, expectSignedIn, factor,
  formSelector, hold, infoPath, invite, mailed, mockHosted, mount, own, verifyFactor, watchFor,
} from './hosted-page.helpers';
import { test } from './hosted-page-account.helpers';
import { waitForRequestsSoFar } from './network.helpers';

test.use({ storageApp: app });

const returned = { code: 'returned-code', user_state: 'state' };
const verifier = 'test-verifier-' + 'v'.repeat(43);
const withProof = (page: Page) => page.addInitScript((verifier) => {
  if (!new URLSearchParams(location.search).has('code')) return;
  sessionStorage.setItem('passflow_federated_pkce', JSON.stringify({
    verifier, scopes: ['openid'], expiresAt: Date.now() + 600_000,
  }));
}, verifier);

async function expectClean(page: Page) {
  await expect(page).toHaveURL((url) =>
    !url.searchParams.has('code') && !url.searchParams.has('user_state') && url.hash === '',
  );
}

async function expectFactorFinished(page: Page) {
  await expect(page.getByText("You're signed in", { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Two-Factor Authentication', exact: true })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === mount + '/two-factor-verify');
}

async function expectFailure(page: Page) {
  await expect(page.getByTestId('landing-failed')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'We could not sign you in' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in again', exact: true })).toBeEnabled();
  await expectClean(page);
}

// REQ-order, REQ-settings, REQ-landing
test('late settings during exchange do not interrupt a code return', async ({ page }) => {
  const server = await mockHosted(page, { pkce: true, lateScopes: true });
  await withProof(page);
  const noForm = await watchFor(page, formSelector);
  const releaseSettings = await hold(page, '/app/settings');
  const releaseExchange = await hold(page, exchangePath);
  const exchange = page.waitForRequest('**' + exchangePath);
  const settings = page.waitForResponse('**/app/settings');
  await page.goto(address('/signin', returned));
  const sent = await exchange;
  expect(sent.postDataJSON()).toMatchObject({ authz_code: returned.code });
  expect(sent.postData()).toContain(verifier);
  await expect(page.getByTestId('sign-in-checking')).toBeVisible();
  releaseSettings();
  await (await settings).finished();
  await waitForRequestsSoFar(page);
  await expect(page.getByTestId('signed-in')).toHaveCount(0);
  releaseExchange();
  await expectSignedIn(page);
  await expectClean(page);
  await noForm();
  expect(server.requests(exchangePath)).toHaveLength(1);
  expect(server.requests(statePath)).toHaveLength(0);
});

// REQ-settings, REQ-landing
test('late settings leave the factor owed by an exchange usable', async ({ page }) => {
  const server = await mockHosted(page, { pkce: true, lateScopes: true });
  await withProof(page);
  const noForm = await watchFor(page, formSelector);
  const release = await hold(page, '/app/settings');
  await page.route('**' + exchangePath, (route) => route.fulfill({ json: factor }));
  const exchange = page.waitForResponse('**' + exchangePath);
  await page.goto(address('/signin', returned));
  await (await exchange).finished();
  const settings = page.waitForResponse('**/app/settings');
  release();
  await (await settings).finished();
  await expectClean(page);
  await verifyFactor(page);
  await expectFactorFinished(page);
  await noForm();
  expect(server.requests(exchangePath)).toHaveLength(1);
});

// REQ-landing, REQ-override
for (const [name, query] of [['prompt', { prompt: 'login' }], ['invite_token', { invite_token: invite() }]] as const) {
  test(`a code return finishes despite ${name}`, async ({ page }) => {
    const server = await mockHosted(page, { pkce: true });
    await withProof(page);
    const noForm = await watchFor(page, formSelector + ', [data-testid="invitation-join"]');
    await page.goto(address('/signin', { ...returned, ...query }));
    await expectSignedIn(page);
    await expectClean(page);
    await noForm();
    expect(server.requests(exchangePath).map((request) => request.postDataJSON())).toMatchObject([
      { authz_code: returned.code },
    ]);
  });
}

// REQ-landing
test('a return code from another tab offers a fresh login without an exchange', async ({ page }) => {
  const server = await mockHosted(page, { pkce: true, account: 'previous-person' });
  await page.goto(address('/signin', returned));
  await expectFailure(page);
  await page.getByRole('button', { name: 'Sign in again', exact: true }).click();
  await expectPrompt(page);
  await waitForRequestsSoFar(page);
  expect(server.requests(exchangePath)).toHaveLength(0);
  expect(server.requests('/oidc/token')).toHaveLength(0);
});

// REQ-landing, REQ-prompt
for (const exit of ['reload', 'Sign in again then browser Back']) {
  test(`${exit} after a failed return never resumes an older account`, async ({ page }) => {
    const server = await mockHosted(page, { pkce: true, account: 'previous-person' });
    const noSuccess = await watchFor(page, '[data-testid="signed-in"]');
    const popups: Page[] = [];
    page.on('popup', (popup) => popups.push(popup));

    // A valid target makes an accidental completion observable even without a success screen.
    await page.goto(address('/signin', { ...returned, redirectto: own }));
    await expectFailure(page);
    await expect(page).toHaveURL((url) => url.searchParams.get('prompt') === 'login');
    await expect(page.getByTestId('landing-failed')).toBeVisible();

    if (exit === 'reload') {
      await page.reload();
    } else {
      await page.getByRole('button', { name: 'Sign in again', exact: true }).click();
      await expectPrompt(page);
      await page.goBack();
    }

    const failure = page.getByTestId('landing-failed');
    await expect(failure.or(page.getByLabel('Email', { exact: true }))).toBeVisible({ timeout: 20_000 });
    if (await failure.isVisible()) await expectFailure(page);
    else await expectForm(page);
    await expectClean(page);
    await expect(page.getByText("You're signed in", { exact: true })).toHaveCount(0);
    await expectNoDeparture(page, server);
    await noSuccess();
    expect(server.requests(exchangePath)).toHaveLength(0);
    for (const visit of server.visits()) {
      const { origin, pathname } = new URL(visit);
      expect(origin + pathname).toBe(appOrigin + mount + '/signin');
    }
    expect(popups).toHaveLength(0);
  });
}

// REQ-order, REQ-landing
test('a factor wins over an invitation and an older account', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  const noForm = await watchFor(page, formSelector + ', [data-testid="invitation-join"]');
  const query = { user_state: 'state', invite_token: invite() };
  await page.goto(address('/signin', query) + '#tfa_token=' + factor.tfa_token);
  await expectFactor(page);
  await expectClean(page);
  expect(server.requests('/auth/validate')).toHaveLength(0);
  await verifyFactor(page);
  await expectFactorFinished(page);
  await noForm();
});

// REQ-order, REQ-landing
test('email verification wins over an invalid target', async ({ page }) => {
  await mockHosted(page, { account: 'previous-person' });
  await page.goto(address('/signin', { redirectto: '/elsewhere' }) + mailed);
  await expect(page.getByRole('textbox')).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(page.getByRole('button', { name: 'Verify', exact: true })).toBeVisible();
  await expect(page.getByTestId('start-from-app')).toHaveCount(0);
  await expectClean(page);
});

// REQ-landing, REQ-exit
test('an emailed return code completes a new sign-in over a live account', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  await page.goto(address('/signin', { user_state: 'state' }) + mailed);
  await expectClean(page);
  await expect(page).toHaveURL((url) => url.searchParams.get('prompt') === 'login');
  const release = await hold(page, infoPath);
  const validated = page.waitForRequest('**/auth/validate');
  const read = page.waitForRequest('**' + infoPath);
  await page.getByRole('textbox').fill('246810');
  const challenge = await validated;
  expect(challenge.postDataJSON()).toMatchObject({ challenge_id: 'return-mail', otp: '246810' });
  expect(server.traffic.indexOf(await read)).toBeGreaterThan(server.traffic.indexOf(challenge));
  await expect(page.getByTestId('signed-in')).toHaveCount(0);
  release();
  await expectSignedIn(page);
  expect(server.requests('/auth/validate')).toHaveLength(1);
  await page.reload();
  await expectPrompt(page);
});

// REQ-discovery, REQ-override
test('a factor naming its app works without waiting for discovery', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  const release = await hold(page, '/settings');
  const noForm = await watchFor(page, formSelector);
  try {
    await page.goto(appOrigin + mount + '/signin?user_state=state#tfa_token=' + factor.tfa_token);
    await expectFactor(page);
    await expectClean(page);
    expect(server.requests(statePath)[0]?.headers()['x-passflow-clientid']).toBe(app);
    await noForm();
  } finally {
    release();
  }
});

// REQ-discovery, REQ-override
for (const kind of ['valid', 'malformed']) {
  test(`discovery precedes a ${kind} factor return`, async ({ page }) => {
    const server = await mockHosted(page, { account: 'previous-person' });
    const release = await hold(page, '/settings');
    const pending = page.waitForRequest((r) => new URL(r.url()).pathname === '/settings');
    // Neither token supplies the app, so both returns need discovery.
    const token = kind === 'valid' ? jwt({ type: 'tfa', challenge_id: 'factor' }) : 'not-a-token';
    const url = appOrigin + mount + '/signin?user_state=state#tfa_token=' + token;
    const navigation: string[] = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigation.push(frame.url());
    });
    await page.goto(url);
    await pending;
    await waitForRequestsSoFar(page);
    expect(navigation.every((visited) => visited === url)).toBe(true);
    expect(page.url()).toBe(url);
    expect(server.requests(statePath)).toHaveLength(0);
    expect(server.requests(infoPath)).toHaveLength(0);
    await expect(page.locator(formSelector)).toHaveCount(0);
    release();
    if (kind === 'valid') {
      await expectFactor(page);
      await expectClean(page);
      expect(server.requests(statePath)[0]?.headers()['x-passflow-clientid']).toBe(app);
    } else {
      await expectFailure(page);
      expect(server.requests(statePath)).toHaveLength(0);
    }
  });
}
