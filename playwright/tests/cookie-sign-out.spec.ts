import type { Page, Request } from '@playwright/test';
import { expect, test } from '../fixture';
import {
  active,
  api,
  button,
  email,
  expectSession,
  expectSetup,
  installApp,
  noRetry,
  openApp,
  originError,
  setCookies,
  settled,
  setupText,
  startSession,
} from './cookie-app.helpers';
import { appOrigin } from './email-verification.helpers';
import { hold } from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { type Answer, err, mockRoute } from './push-runtime.helpers';

const logout = '/auth/logout';
const end = '/oidc/end_session';
const info = `${end}/info`;
const saml = 'https://identity.example.test/end';
const destination = 'https://app.example.test/bye';
const returnTo = 'https://app.example.test/home?tab=a%20b&next=1';
const generic = "We couldn't sign you out. Try again.";
const confirm = (page: Page) => button(page, 'Sign out');
const account = (page: Page) => page.getByRole('button', { name: /mailbox@example\.com/ });

type Failure = '500' | 'offline' | 'unlisted origin';

async function server(page: Page, options: { failure?: Failure; saml?: boolean; refuseForm?: boolean } = {}) {
  await installApp(page);
  await setCookies(page);
  const order: string[] = [];
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname;
    if (req.method() !== 'OPTIONS' && [logout, info, end, '/user/logout'].includes(path)) order.push(path);
  });
  const reads = await mockRoute(page, info, 'GET', (request, i) => {
    expect(new URL(request.url()).origin).toBe(appOrigin);
    return { json: { csrf_token: `one-use-${i}`, app_name: 'Notes', account: email } };
  });
  const forms = await mockRoute(page, end, 'POST', (_, i) =>
    options.refuseForm && !i ? err(500, 'error.internal') : { json: { redirect_url: destination } },
  );
  const calls: Request[] = [];
  await page.route(`**${logout}`, async (route) => {
    const req = route.request();
    const headers = {
      'access-control-allow-origin': appOrigin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'POST',
      'access-control-allow-headers': req.headers()['access-control-request-headers'] ?? 'content-type,x-passflow-csrf',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    calls.push(req);
    let answer: Answer = options.saml ? { json: { saml_logout_url: saml } } : { status: 204 };
    if (calls.length === 1) {
      if (options.failure === 'offline') return route.abort('failed');
      if (options.failure === '500') answer = err(500, 'error.internal');
      if (options.failure === 'unlisted origin') answer = err(403, originError);
    }
    await route.fulfill({ ...answer, headers });
  });
  for (const target of [saml, destination]) {
    await page.route(target, (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Signed out</h1>' }));
  }
  return { calls, forms, reads, order };
}

async function openConfirmation(page: Page, query: Record<string, string> = {}) {
  await openApp(page, 'confirm', { client_id: 'notes', ...query });
  await startSession(page);
  await expect(confirm(page)).toBeEnabled();
}

function checkForm(request: Request, index: number) {
  expect(new URL(request.url()).origin).toBe(appOrigin);
  expect(request.headers()['content-type']).toMatch(/^application\/x-www-form-urlencoded/i);
  const fields = new URLSearchParams(request.postData() ?? '');
  expect(fields.getAll('confirm')).toEqual(['1']);
  expect(fields.getAll('csrf_token')).toEqual([`one-use-${index}`]);
}

async function checkLogout(calls: Request[], count = 1, redirect?: string) {
  await expect.poll(() => calls.length).toBe(count);
  for (const request of calls) {
    expect(request.method()).toBe('POST');
    await expectSession(request);
    const body = request.postData() ? request.postDataJSON() : {};
    if (redirect) expect(body).toMatchObject({ post_logout_redirect_uri: redirect });
    else expect(body).not.toHaveProperty('post_logout_redirect_uri');
  }
}

for (const failure of ['500', 'offline', 'unlisted origin'] as const) {
  const copy = failure === 'unlisted origin' ? setupText : generic;
  // Core sends a logout that got no answer once more, in the background.
  const sentByClick = failure === 'offline' ? 2 : 1;
  for (const view of ['button', 'child'] as const) {
    test(`LoginButton ${view} keeps the account after ${failure} and clears the error on the next click`, async ({ page }) => {
      const { calls } = await server(page, { failure });
      await openApp(page, view);
      await startSession(page);
      await expect(account(page)).toBeEnabled();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await account(page).click();

      const message = view === 'child' ? page.getByText(`App says: ${copy}`, { exact: true }) : page.getByRole('alert');
      await expect(message).toBeVisible();
      if (view === 'button') await expect(message).toHaveText(copy);
      if (failure === 'unlisted origin') await noRetry(page);
      await expect(page.getByText('Test diagnostic')).toHaveCount(0);
      await expect(active(page)).toBeVisible();
      await expect(page.getByText(/^Events: .*signout:/)).toHaveCount(0);
      await expect(account(page)).toBeEnabled();
      await checkLogout(calls, sentByClick);

      const release = await hold(page, logout);
      try {
        const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url() === api + logout);
        await account(page).click();
        await sent;
        await expect(message).toBeHidden();
        await expect(account(page)).toBeDisabled();
      } finally {
        release();
      }
      await expect(button(page, 'Sign in')).toBeEnabled();
      await expect(page.getByText('No active session')).toBeVisible();
      expect(calls).toHaveLength(sentByClick + 1);
    });
  }

  test(`SignOutFlow keeps the confirmation and account after ${failure} without posting the form`, async ({ page }) => {
    const api = await server(page, { failure });
    await openConfirmation(page);
    const before = page.url();
    await confirm(page).click();

    await expect(page.getByRole('alert')).toHaveText(copy);
    if (failure === 'unlisted origin') await noRetry(page);
    await expect(page.getByText('Test diagnostic')).toHaveCount(0);
    await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
    await expect(active(page)).toBeVisible();
    await expect(confirm(page)).toBeEnabled();
    await waitForRequestsSoFar(page);
    await expect(page).toHaveURL(before);
    await checkLogout(api.calls, sentByClick);
    expect(api.forms).toHaveLength(0);
    expect(api.order).not.toContain('/user/logout');
  });
}

for (const view of ['signin', 'override'] as const) {
  test(
    view === 'signin'
      ? 'LoginButton explains why a cookie app cannot open hosted sign-in'
      : 'LoginButton stays quiet for a different sign-in start failure',
    async ({ page }) => {
      await installApp(page, { json: view === 'override' });
      await openApp(page, view);
      const before = page.url();
      await button(page, 'Sign in').click();
      await expect(page.getByText('Events: error:auth-redirect', { exact: true })).toBeVisible();
      await settled(page);
      if (view === 'signin') {
        await expectSetup(page);
        await expect(page.getByRole('alert')).toHaveText(setupText);
      } else {
        await expect(page.getByRole('alert')).toHaveCount(0);
        await expect(page.getByText(/OVERRIDE_NOT_SUPPORTED|not set up correctly/)).toHaveCount(0);
      }
      await expect(button(page, 'Sign in')).toBeEnabled();
      await expect(page).toHaveURL(before);
    },
  );
}

for (const withSaml of [true, false]) {
  test(`confirm ends the cookie session before the form and follows the ${withSaml ? 'SAML' : 'form'} address`, async ({
    page,
  }) => {
    const log = await server(page, { saml: withSaml });
    await openConfirmation(page, withSaml ? { post_logout_redirect_uri: returnTo } : {});
    const release = await hold(page, logout);
    try {
      const sent = page.waitForRequest((r) => r.url() === api + logout && r.method() === 'POST');
      await confirm(page).click();
      await sent;
      await waitForRequestsSoFar(page);
      expect(log.forms).toHaveLength(0);
    } finally {
      release();
    }
    await expect(page).toHaveURL(withSaml ? saml : destination);
    await checkLogout(log.calls, 1, withSaml ? returnTo : undefined);
    expect(log.order.filter((path) => path !== info)).toEqual([logout, end]);
    checkForm(log.forms[0]!, log.reads.length - 1);
  });
}

test('after a refused form, confirm renews only the CSRF token and keeps the SAML destination', async ({ page }) => {
  const log = await server(page, { saml: true, refuseForm: true });
  await openConfirmation(page);
  const firstReads = log.reads.length;
  await confirm(page).click();
  await expect(page.getByRole('alert')).toHaveText(generic);
  await expect(confirm(page)).toBeEnabled();
  checkForm(log.forms[0]!, firstReads - 1);
  expect(log.order.slice(firstReads)).toEqual([logout, end]);

  await confirm(page).click();
  await expect(page).toHaveURL(saml);
  expect(log.order.slice(firstReads)).toEqual([logout, end, info, end]);
  checkForm(log.forms[1]!, firstReads);
  await checkLogout(log.calls);
});

test('SignOutFlow without a client posts only the confirmation form', async ({ page }) => {
  const log = await server(page);
  await openApp(page, 'standalone', { client_id: 'notes' });
  await confirm(page).click();
  await expect(page).toHaveURL(destination);
  expect(log.order.filter((path) => path !== info)).toEqual([end]);
  checkForm(log.forms[0]!, log.reads.length - 1);
});
