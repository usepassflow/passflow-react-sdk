import { expect, test } from '../fixture';
import { appOrigin, codeInput, codeStep, password } from './email-verification.helpers';
import {
  address, app, expectDestination, expectForm, expectNoDeparture, expectPrompt, expectSignedIn, expectStopped,
  foreign, formSelector, hold, infoPath, invite, mockHosted, own, readMessage, submit, urlError, watchFor,
} from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';

// REQ-gate, REQ-navigation
test('a live account waits for the read and loads the exact target document', async ({ page }) => {
  await mockHosted(page, { account: 'previous-person' });
  const noForm = await watchFor(page, formSelector);
  const release = await hold(page, infoPath);
  const target = own + '/?tab=one%20two&prompt=keep#details';
  const request = page.waitForRequest('**' + infoPath);
  await page.goto(address('', { redirectto: target }));
  expect((await request).method()).toBe('POST');
  await expect(page.getByTestId('session-loading')).toBeVisible();
  await expect(page.locator(formSelector)).toHaveCount(0);
  const document = page.waitForRequest((r) => r.isNavigationRequest() && new URL(r.url()).pathname === own);
  release();
  await expectDestination(page, appOrigin + own + '?tab=one%20two&prompt=keep#details');
  expect((await document).resourceType()).toBe('document');
  await noForm();
});

// REQ-retry
for (const path of ['signin', 'invitation']) {
  for (const status of [403, 500] as const) {
    test(`${path} keeps its address on ${status} and retries the read`, async ({ page }) => {
      const server = await mockHosted(page, { account: status });
      const url = address('/' + path, path === 'invitation' ? { invite_token: invite() } : {});
      await page.goto(url);
      const error = page.getByTestId('session-error');
      await expect(error).toBeVisible();
      await expect(error).toContainText(readMessage(status));
      await expect(page).toHaveURL(url);
      await expect(page.locator(formSelector)).toHaveCount(0);
      const again = page.getByRole('button', { name: 'Sign in again', exact: true });
      if (status === 403) await expect(again).toBeEnabled();
      else await expect(again).toHaveCount(0);

      server.state.account = 'previous-person';
      const retry = page.waitForRequest('**' + infoPath);
      await page.getByRole('button', { name: 'Try again', exact: true }).click();
      expect((await retry).method()).toBe('POST');
      if (path === 'invitation') await expect(page.getByTestId('invitation-join')).toBeVisible();
      else await expectSignedIn(page);
      await expect(error).toHaveCount(0);
    });
  }
}

// REQ-retry, REQ-selectors
test('a refused account can sign in again with the public form controls', async ({ page }) => {
  await mockHosted(page, { account: 403 });
  await page.goto(address('/signin'));
  await page.getByRole('button', { name: 'Sign in again', exact: true }).click();
  await expectPrompt(page);
  await page.locator('#email_or_username').fill('mailbox@example.com');
  await page.locator('#password').fill(password);
  const login = page.waitForRequest('**/auth/login');
  await page.locator('.passflow-button-signin').click();
  expect((await login).method()).toBe('POST');
  await expectSignedIn(page);
});

// REQ-order, REQ-prompt
for (const account of ['previous-person', 500] as const) {
  test(`an explicit login beats an older account and a failed read: ${account}`, async ({ page }) => {
    await mockHosted(page, { account });
    const read = page.waitForResponse('**' + infoPath);
    await page.goto(address('/signin', { prompt: 'login' }));
    await (await read).finished();
    await expectPrompt(page);
    await expect(page.getByTestId('session-error')).toHaveCount(0);
  });
}

// REQ-order, REQ-stop
for (const flow of ['signin', 'signup']) {
  test(`an invalid target beats the login prompt on ${flow}`, async ({ page }) => {
    const server = await mockHosted(page, { account: 'previous-person' });
    const noForm = await watchFor(page, 'form, #password, ' + formSelector);
    await page.goto(address('/' + flow, { redirectto: foreign, prompt: 'login' }));
    await expectStopped(page);
    await expectNoDeparture(page, server);
    await noForm();
  });
}

// REQ-navigation
for (const provider of ['Google', 'SSO']) {
  test(`${provider} cannot start over an invalid target`, async ({ page }) => {
    const server = await mockHosted(page, { providers: true });
    await page.route('**/auth/federated/**', (route) => route.fulfill({ status: 400, json: {} }));
    await page.route('**/auth/enterprise/resolve', (route) => route.fulfill({
      json: { available: true, connections: [{ connection_id: 'work', display_name: 'Work', protocol: 'oidc' }] },
    }));
    await page.goto(address('/signin', { ...urlError, redirectto: foreign }));
    await expect(page.getByText(urlError.message, { exact: true })).toBeVisible();
    if (provider === 'Google') {
      await page.getByRole('button', { name: /google/i }).click();
    } else {
      await page.getByRole('button', { name: 'Sign In with SSO', exact: true }).click();
      const next = page.getByRole('button', { name: 'Continue', exact: true });
      await expect(next.or(page.getByTestId('start-from-app'))).toBeVisible();
      if (await next.isVisible()) {
        await page.getByRole('textbox', { name: 'Email', exact: true }).fill('mailbox@example.com');
        await next.click();
      }
    }
    await expectStopped(page);
    await expectNoDeparture(page, server);
    expect(server.traffic.filter((r) => /\/auth\/(federated\/|enterprise\/start)/.test(new URL(r.url()).pathname)))
      .toHaveLength(0);
  });
}

test('the Sign In link leaves the redirect error behind', async ({ page }) => {
  await mockHosted(page);
  const kept = { state: 'parent-state', invite_token: invite(), unrelated: 'keep me' };
  await page.goto(address('/signup', {
    ...urlError, code: 'old-code', error_description: 'Old detail.', error_uri: 'https://return.example.test/why', ...kept,
  }));
  await expect(page.getByText(urlError.message, { exact: true })).toBeVisible();
  const link = page.getByRole('link', { name: 'Sign In', exact: true });
  const href = new URL((await link.getAttribute('href')) ?? '', appOrigin);
  expect(Object.fromEntries(href.searchParams)).toEqual({ appid: app, ...kept, prompt: 'login' });
  await link.click();
  await expect(page).toHaveURL((url) => url.pathname === href.pathname);
  await expect(page.locator('#email_or_username')).toBeVisible();
  await expect(page.getByText(urlError.message, { exact: true })).toHaveCount(0);
});

// REQ-order, REQ-error-form, REQ-navigation
test('a URL error beats a return code and password sign-in loads the target', async ({ page }) => {
  await mockHosted(page);
  await page.goto(address('/signin', { ...urlError, code: 'unclaimed', user_state: 'missing', redirectto: own + '/' }));
  await expect(page.getByText(urlError.message, { exact: true })).toBeVisible();
  await expectForm(page);
  await submit(page);
  await expectDestination(page, appOrigin + own);
});

// REQ-error-form, REQ-persistent-code
test('the error form keeps the email step over an invalid target', async ({ page }) => {
  const server = await mockHosted(page);
  await page.route('**/auth/login', (route) => route.fulfill({ json: codeStep('from-error') }));
  await page.goto(address('/signin', { ...urlError, redirectto: foreign }));
  await expect(page.getByText(urlError.message, { exact: true })).toBeVisible();
  await submit(page);
  await expect(codeInput(page)).toBeVisible();
  await expect(page).toHaveURL((url) => url.searchParams.get('prompt') === 'login');
  await codeInput(page).fill('135');
  await waitForRequestsSoFar(page);
  await expect(codeInput(page)).toHaveValue('135');
  const verified = page.waitForRequest('**/auth/validate');
  await codeInput(page).fill('135790');
  expect((await verified).postDataJSON()).toMatchObject({ challenge_id: 'from-error', otp: '135790' });
  await expectStopped(page);
  await expectNoDeparture(page, server);
});
