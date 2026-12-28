import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, codeInput, codeStep } from './email-verification.helpers';
import { failState, onState, screen } from './enrollment-contract.helpers';
import { linkBeginPath, linkConfirmPath, linkToken, statusPath, validationPath } from './enrollment-link-session.helpers';
import { completedData, confirmData, finish, paths, setupData, showCodes } from './enrollment-runtime.helpers';
import {
  address, app, expectDestination, expectFactor, expectForm, expectNoDeparture, expectPrompt, factor, failure, type HostedServer, infoPath,
  invite, mailed, mockHosted, mount, own, submit, urlError, urlErrorText, watchFor,
} from './hosted-page.helpers';
import { test } from './hosted-page-account.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { expiresAt, setupPasswordless } from './passwordless-approval.helpers';
import appSettings from './responses/app-settings-default.json';

test.use({ storageApp: app });

declare global {
  interface Window {
    recordCounter: (key: string) => Promise<number>;
  }
}

const back = (page: Page) => page.getByRole('button', { name: /back to sign in/i });

// REQ-exit
for (const exit of ['reload', 'Back to sign in']) {
  test(`${exit} from a second factor forces fresh credentials`, async ({ page }) => {
    const server = await mockHosted(page, { account: 'previous-person' });
    if (exit === 'Back to sign in') await onState(page, (route) => failState(route, 'error.not.implemented', 501));
    await page.goto(address('/signin', { redirectto: own }) + '#tfa_token=' + factor.tfa_token);
    if (exit === 'reload') {
      await expectFactor(page);
      await page.reload();
    } else {
      await expect(screen(page, 'unavailable')).toBeVisible();
      await back(page).click();
    }
    await expectPrompt(page);
    await expectNoDeparture(page, server);
  });
}

// REQ-exit, REQ-override
for (const origin of ['landing', 'form']) {
  for (const exit of ['reload', 'cancel']) {
    test(`${exit} on the ${origin} email step returns to the form`, async ({ page }) => {
      const server = await mockHosted(page, { account: 'previous-person' });
      const query = { redirectto: own, keep: 'preserved' };
      if (origin === 'form') {
        await page.route('**/auth/login', (route) => route.fulfill({ json: codeStep() }));
        await page.goto(address('/signin', { ...query, ...urlError }));
        await submit(page);
        await expect(codeInput(page)).toBeVisible();
      } else {
        await page.goto(address('/signin', query) + mailed);
        await expect(page.getByRole('textbox')).toHaveAttribute('autocomplete', 'one-time-code');
      }
      await expect(page).toHaveURL((url) =>
        url.pathname === mount + '/signin' && url.hash === '' && url.searchParams.get('prompt') === 'login' &&
        url.searchParams.get('redirectto') === own && url.searchParams.get('keep') === 'preserved',
      );
      if (exit === 'reload') await page.reload();
      else await page.getByRole('button', { name: /^(Use a different account|Back to sign in)$/i }).click();
      await expectPrompt(page);
      await expectNoDeparture(page, server);
      await page.getByLabel('Email', { exact: true }).fill('another@example.com');
      await expect(page.getByLabel('Email', { exact: true })).toHaveValue('another@example.com');
      await expect(page.locator('[autocomplete="one-time-code"]')).toHaveCount(0);
      expect(server.requests('/auth/validate')).toHaveLength(0);
    });
  }
}

const destination = { redirectto: own, invite_token: invite() };
const identifiers = { email: 'prior@example.com', phone: '+447700900123', username: 'prior_user' };
const oldQuery = { ...destination, ...identifiers, ...urlError };

async function expectPromptReturn(page: Page, server: HostedServer) {
  await expectPrompt(page);
  const url = new URL(page.url());
  expect(url.origin).toBe(appOrigin);
  expect(url.hash).toBe('');
  for (const [name, value] of Object.entries({ ...destination, prompt: 'login' })) {
    expect(url.searchParams.getAll(name), name).toEqual([value]);
  }
  for (const name of ['error', 'message', 'challenge_id', 'otp']) {
    expect(url.searchParams.has(name), name).toBe(false);
  }
  await expect(page.getByText(urlErrorText, { exact: true })).toHaveCount(0);
  await expect(page.locator('[autocomplete="one-time-code"]')).toHaveCount(0);
  await expectNoDeparture(page, server);
  return url;
}

async function expectFreshReturn(page: Page, server: HostedServer) {
  const url = await expectPromptReturn(page, server);
  for (const name of Object.keys(identifiers)) {
    expect(url.searchParams.has(name), name).toBe(false);
  }
  const email = page.getByLabel('Email', { exact: true });
  expect(Object.values(identifiers)).not.toContain(await email.inputValue());
}

// REQ-exit
test('Sign In from forgot password keeps the target and invite, not the old identity or error', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  await page.goto(address('/forgot-password', { ...oldQuery, default_method: 'email_or_username' }));
  await expect(page.getByRole('button', { name: 'Send reset instructions' })).toBeVisible();
  await page.getByText('Sign In', { exact: true }).click();
  await expectFreshReturn(page, server);
  expect(server.requests('/auth/password/reset')).toHaveLength(0);
});

async function editCodeRecipient(page: Page, server: HostedServer) {
  await expect(page).toHaveURL((url) => url.pathname === mount + '/verify-challenge-otp');
  await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeVisible();
  // The manual screen can present Edit as an icon-only button.
  await page.getByRole('button', { name: /edit|change|^$/i }).click();
  await expectFreshReturn(page, server);
  expect(server.requests('/auth/passwordless/complete')).toHaveLength(0);
}

// REQ-exit
for (const flow of ['signin', 'signup']) {
  test(`editing the passwordless ${flow} email returns to a fresh sign-in with the target and invite`, async ({ page }) => {
    const server = await mockHosted(page, { account: 'previous-person' });
    await setupPasswordless(page, { pkce: false, magic: false });
    await page.route('**/auth/passwordless/start', (route) =>
      route.fulfill({ json: { challenge_id: 'mail-code', expires_at: expiresAt } }),
    );
    await page.goto(address('/' + flow, oldQuery));
    await page.getByLabel('Email', { exact: true }).fill(identifiers.email);
    await page.getByRole('button', { name: /with (email )?(code|OTP)$/i }).click();
    await editCodeRecipient(page, server);
  });
}

// REQ-exit
test('editing a texted code recipient keeps the target and invite without forwarding the phone', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  await page.route('**/app/settings', (route) => route.fulfill({
    json: {
      ...appSettings, id: app, active: true, force_passwordless_login: false,
      auth_strategies: [
        ...appSettings.auth_strategies,
        { type: 'internal', strategy: { identity: 'phone', challenge: 'password', transport: 'none' } },
        { type: 'internal', strategy: { identity: 'phone', challenge: 'otp', transport: 'sms' } },
      ],
    },
  }));
  await page.route('**/auth/passwordless/start', (route) =>
    route.fulfill({ json: { challenge_id: 'sms-code', expires_at: expiresAt } }),
  );
  await page.goto(address('/signin', oldQuery));
  await page.getByRole('button', { name: 'Use phone' }).click();
  const phone = page.locator('input#phone');
  await phone.fill('');
  await phone.pressSequentially(identifiers.phone);
  await page.getByRole('button', { name: 'Sign In with SMS code' }).click();
  await editCodeRecipient(page, server);
});

// REQ-exit
test('Back to sign in after an email verification link restores the form without navigating', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  const message = 'We sent you a link. Check your email.';
  await page.route('**/auth/login', (route) =>
    route.fulfill({ json: { email_verification_required: true, message } }),
  );
  const original = address('/signin', oldQuery);
  await page.goto(original);
  await expect(page.getByText(urlErrorText, { exact: true })).toBeVisible();
  await submit(page);
  await expect(page.getByRole('status')).toContainText(message);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page).toHaveURL(original);
  const visits = server.visits();
  const noSignIn = await watchFor(page, '[data-testid="signed-in"]');
  await back(page).click();
  await expectForm(page);
  await expect(page.getByRole('status').filter({ hasText: message })).toHaveCount(0);
  await expect(page.locator('[autocomplete="one-time-code"]')).toHaveCount(0);
  await expectNoDeparture(page, server);
  await noSignIn();
  await expect(page).toHaveURL(original);
  expect(server.visits()).toEqual(visits);
  expect(server.requests('/auth/validate')).toHaveLength(0);
});

// REQ-landing, REQ-exit
for (const exit of ['browser Back', 'Back to sign in']) {
  test(`${exit} from a factor never restores the accepted email landing`, async ({ page }) => {
    const server = await mockHosted(page, { account: 'previous-person' });
    await page.route('**/auth/validate', (route) => route.fulfill({ json: factor }));
    if (exit === 'Back to sign in') {
      await onState(page, (route) => failState(route, 'error.not.implemented', 501));
    }
    // An error in this URL would take precedence over the landing.
    await page.goto(address('/signin', { ...destination, ...identifiers }) + mailed);
    await expect(page).toHaveURL((url) => !url.hash && url.searchParams.get('prompt') === 'login');
    await page.locator('[autocomplete="one-time-code"]').fill('246810');
    if (exit === 'browser Back') await expectFactor(page);
    else await expect(screen(page, 'unavailable')).toBeVisible();

    const noReplay = await watchFor(page, '[autocomplete="one-time-code"]');
    if (exit === 'browser Back') {
      // History can retain identifiers from the original sign-in address.
      await page.goBack();
      await expectPromptReturn(page, server);
    } else {
      await back(page).click();
      await expectFreshReturn(page, server);
    }
    await noReplay();
    expect(server.requests('/auth/validate').map((request) => request.postDataJSON())).toMatchObject([
      { challenge_id: 'return-mail', otp: '246810' },
    ]);
  });
}

// REQ-exit
test('leaving a setup link forces fresh credentials', async ({ page }) => {
  await mockHosted(page, { account: 'previous-person' });
  await page.route('**' + validationPath, (route) =>
    failure(route, 400, 'error.2fa.setup.token.already_used', 'This link was already used.'),
  );
  await page.goto(address('/two-factor-setup-magic-link/' + linkToken));
  await expect(screen(page, 'link-error')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expectPrompt(page);
});

// REQ-setup, REQ-exit
test('setup without a pending sign-in returns to the form without a counter write', async ({ page }) => {
  await mockHosted(page, { account: 'previous-person' });
  const counters: string[] = [];
  await page.exposeFunction('recordCounter', (key: string) => counters.push(key));
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (key.startsWith('passflow_2fa_') && key !== 'passflow_2fa_pkce') {
        void window.recordCounter(key);
      }
      write.call(this, key, value);
    };
  });
  await page.goto(address('/two-factor-setup'));
  await expectPrompt(page);
  await waitForRequestsSoFar(page);
  expect(counters).toEqual([]);
});

test('one code sets up the app and finishes the sign-in', async ({ page }) => {
  const server = await mockHosted(page);
  await page.route('**/auth/login', (route) => route.fulfill({ json: factor }));
  await onState(page, (route) => route.fulfill({ json: { enrollment: 'direct' } }));
  await page.route('**' + paths.begin, (route) => route.fulfill({ json: setupData() }));
  await page.route('**' + paths.confirm, (route) => server.complete(route, completedData));
  await page.goto(address('/signin', { redirectto: own }));
  await submit(page);
  await showCodes(page);
  await expectNoDeparture(page, server);

  await finish(page);
  await expectDestination(page, appOrigin + own);
  expect(server.requests(paths.confirm).map((request) => request.postDataJSON())).toEqual([
    expect.objectContaining({ code: '123456', complete_login: true }),
  ]);
  expect(server.requests(paths.verify)).toEqual([]);
});

// REQ-independent, REQ-setup
test('setup during a pending sign-in continues to verification', async ({ page }) => {
  await mockHosted(page, { account: 500 });
  await page.route('**/auth/login', (route) => route.fulfill({ json: factor }));
  await page.route('**' + statusPath, (route) => route.fulfill({ json: { enabled: false } }));
  for (const path of [paths.begin, linkBeginPath]) {
    await page.route('**' + path, (route) => route.fulfill({ json: setupData() }));
  }
  for (const path of [paths.confirm, linkConfirmPath]) {
    await page.route('**' + path, (route) => route.fulfill({ json: confirmData }));
  }
  const read = page.waitForResponse('**' + infoPath);
  await page.goto(address('/signin', { prompt: 'login' }));
  expect((await read).status()).toBe(500);
  await submit(page);
  await expectFactor(page);

  // Put setup one Back away, without reloading the document that holds the pending factor.
  const setup = address('/two-factor-setup');
  await page.evaluate((url) => {
    const current = location.href;
    history.replaceState(null, '', url);
    history.pushState(null, '', current);
  }, setup);
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === mount + '/two-factor-setup');
  await expect(screen(page, 'setup-start')).toBeVisible();
  await showCodes(page);
  await finish(page);
  await expectFactor(page);
  await expect(page.getByTestId('session-error')).toHaveCount(0);
});
