import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForRequestsSoFar } from './network.helpers';
import {
  appOrigin,
  approvalUrl,
  beginMagicLink,
  expectWaitingWithoutCode,
  expiresAt,
  fillCredentials,
  info,
  MATCH_CODE,
  reject,
  setupPasswordless,
} from './passwordless-approval.helpers';

// A login page whose OIDC sign-in request is over: opened that way, or while its form is open.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const parent = 'parent-over';
const callback = 'https://rp.example.test/callback';
const issuer = 'https://auth.example.test';
const expiredId = 'error.auth.flow.parent.expired';
const returnAddress = { redirect_uri: callback, state: 'rp state +/&=', issuer, app_name: 'Acme Portal' };

type Answer = { status: number; json: Record<string, unknown> };
const live: Answer = { status: 200, json: { request_id: parent, ...returnAddress } };
const refused = (status: number, extra: Record<string, unknown> = {}): Answer => ({
  status,
  json: { error: 'invalid_request', error_description: 'server text', ...extra },
});

const serve = async (page: Page, first: Answer, { pkce = false } = {}) => {
  await setupPasswordless(page, { pkce });
  const server = { answer: first, reads: 0, exchanges: 0 };
  await page.route(`**/oidc/requests/${parent}`, (route) => {
    server.reads += 1;
    return route.fulfill(server.answer);
  });
  await page.route('**/auth/session/exchange', (route) => {
    server.exchanges += 1;
    return route.fulfill({ status: 401, json: {} });
  });
  await page.route('**/auth/login', (route) => reject(route, expiredId));
  const landings: { method: string; url: URL; body: string | null }[] = [];
  await page.route(`${callback}**`, (route) => {
    const request = route.request();
    landings.push({ method: request.method(), url: new URL(request.url()), body: request.postData() });
    return route.fulfill({ contentType: 'text/html', body: '<h1>Relying party</h1>' });
  });
  return { server, landings };
};

const setup = async (page: Page, first: Answer) => {
  const served = await serve(page, first);
  await page.goto(`${appOrigin}/hosted/signin?appid=request-over-app&parent_challenge_id=${parent}&keep=a%20b%2fc`);
  return served;
};

const screen = (page: Page) => page.getByTestId('oidc-request-over');
const emailField = (page: Page) => page.getByLabel('Email', { exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

const answerSent = {
  error: 'login_required',
  error_description: 'user is not authenticated',
  state: returnAddress.state,
  iss: issuer,
};

for (const mode of ['query', 'form_post'] as const) {
  test(`an expired request returns to the app by ${mode}, only on the click`, async ({ page }) => {
    const { server, landings } = await setup(
      page,
      refused(400, { id: expiredId, ...returnAddress, ...(mode === 'form_post' ? { response_mode: mode } : {}) }),
    );
    await expect(screen(page)).toBeVisible();
    await expect(
      page.getByText('This sign-in request has expired. Go back to the service to sign in.', { exact: true }),
    ).toBeVisible();
    await expect(emailField(page)).toHaveCount(0);
    await waitForRequestsSoFar(page);
    expect(server.exchanges).toBe(0);
    expect(landings).toEqual([]);

    await button(page, 'Return to Acme Portal').click();

    await expect(page.getByRole('heading', { name: 'Relying party' })).toBeVisible();
    expect(landings).toHaveLength(1);
    const [landing] = landings;
    if (!landing) throw new Error('Expected the return to the app');
    expect(landing.method).toBe(mode === 'query' ? 'GET' : 'POST');
    const fields = mode === 'query' ? landing.url.searchParams : new URLSearchParams(landing.body ?? '');
    expect(Object.fromEntries(fields)).toEqual(answerSent);
  });
}

test('a request the server does not know starts again without it', async ({ page }) => {
  await setup(page, refused(404, { id: 'error.auth.flow.parent.not.found' }));
  await expect(
    page.getByText("We couldn't find this sign-in request. Start again, or go back to the service and sign in there.", { exact: true }),
  ).toBeVisible();

  await button(page, 'Start again').click();

  await expect(emailField(page)).toBeVisible();
  expect(new URL(page.url()).search).toBe('?appid=request-over-app&keep=a%20b%2fc');
});

test('a form whose request ended while it was open reloads to the screen that leads back to the app', async ({ page }) => {
  const { server } = await setup(page, live);
  await expect(emailField(page)).toBeVisible();
  server.answer = refused(400, { id: expiredId, ...returnAddress });

  await fillCredentials(page);
  await button(page, 'Sign In').click();

  await expect(screen(page)).toBeVisible();
  await expect(button(page, 'Return to Acme Portal')).toBeVisible();
  await expect(emailField(page)).toHaveCount(0);
  await waitForRequestsSoFar(page);
  // The first load, the check after the refusal, and the one reload.
  expect(server.reads).toBe(3);
});

test('a server that does not name the reason keeps the form and its alert', async ({ page }) => {
  const { server } = await setup(page, live);
  await expect(emailField(page)).toBeVisible();
  server.answer = refused(400);

  await fillCredentials(page);
  await button(page, 'Sign In').click();

  await expect(page.getByRole('alert')).toHaveText('This sign-in request has expired. Start again.');
  await expect.poll(() => server.reads).toBe(2);
  await waitForRequestsSoFar(page);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(button(page, 'Start again')).toBeVisible();
  await expect(emailField(page)).toHaveValue('mailbox@example.com');
  expect(server.reads).toBe(2);
});

test('a live device request, answered 404 without an id, shows the form', async ({ page }) => {
  const { server, landings } = await setup(page, refused(404));
  await expect(emailField(page)).toBeVisible();
  await expect(screen(page)).toHaveCount(0);
  expect(server.exchanges).toBe(1);
  expect(landings).toEqual([]);
});

test('an opened approval link of a request that is over still asks for the approval', async ({ page }) => {
  const { server, landings } = await serve(page, refused(400, { id: expiredId, ...returnAddress }));
  await page.route('**/auth/passwordless/approval/info', (route) => route.fulfill({ json: info() }));

  await page.goto(approvalUrl({ parent_challenge_id: parent }));

  await expect(page.getByTestId('passwordless-approval')).toBeVisible();
  await expect(button(page, 'Sign in')).toBeEnabled();
  await waitForRequestsSoFar(page);
  await expect(screen(page)).toHaveCount(0);
  expect(server.exchanges).toBe(1);
  expect(landings).toEqual([]);
});

const openExpiredWait = async (page: Page, later: Answer) => {
  await page.clock.install();
  const { server } = await serve(page, live, { pkce: true });
  let status = 'pending';
  await page.route('**/auth/passwordless/start', (route) =>
    route.fulfill({ json: { challenge_id: 'wait-row', expires_at: expiresAt, match_code: MATCH_CODE } }),
  );
  await page.route('**/auth/passwordless/status', (route) => route.fulfill({ json: { status } }));
  await beginMagicLink(page, 'signin', `?appid=request-over-app&parent_challenge_id=${parent}`);
  await expectWaitingWithoutCode(page);
  expect(new URL(page.url()).searchParams.get('challenge_id')).toBe('wait-row');
  status = 'expired';
  await page.clock.runFor(3_100);
  await expect(page.getByText('This link expired. Start again.', { exact: true })).toBeVisible();
  server.answer = later;
  return server;
};

test('"Start again" in a waiting tab leads back to the app when the request is over too', async ({ page }) => {
  await openExpiredWait(page, refused(400, { id: expiredId, ...returnAddress }));

  await button(page, 'Start again').click();

  await expect(screen(page)).toBeVisible();
  await expect(button(page, 'Return to Acme Portal')).toBeVisible();
  await expect(emailField(page)).toHaveCount(0);
});

test('"Start again" in a waiting tab ends on the form when the server does not name the reason', async ({ page }) => {
  const server = await openExpiredWait(page, refused(400));

  await button(page, 'Start again').click();

  await expect(page).toHaveURL((url) => url.pathname === '/web/signin' && !url.searchParams.has('challenge_id'));
  // The first load and the check after the click: no reload, which would read once more.
  await expect.poll(() => server.reads).toBe(2);
  await waitForRequestsSoFar(page);
  await expect(emailField(page)).toBeVisible();
  await expect(screen(page)).toHaveCount(0);
  expect(server.reads).toBe(2);
});

test('the form appears once, after the request was read, and keeps what is typed', async ({ page }) => {
  await serve(page, { status: 200, json: { request_id: parent } });
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/oidc/requests/${parent}`, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto(`${appOrigin}/hosted/signin?appid=request-over-app&parent_challenge_id=${parent}`);

  await expect(page.getByRole('status')).toHaveText('Continuing…');
  await expect(emailField(page)).toHaveCount(0);

  const exchanged = page.waitForResponse('**/auth/session/exchange');
  release();
  await emailField(page).fill('person@example.com');
  await exchanged;
  await expect(emailField(page)).toHaveValue('person@example.com');
});
