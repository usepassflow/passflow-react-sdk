import type { Page, Request } from '@playwright/test';
import { expect, test } from '../fixture';
import {
  api,
  button,
  cookieSession,
  expectSession,
  expectSetup,
  installApp,
  jsonSession,
  openApp,
  originError,
  owed,
  setCookies,
  settled,
} from './cookie-app.helpers';
import { appOrigin, jwt } from './email-verification.helpers';
import { factorChallenge, factorPaths, statePath } from './enrollment-contract.helpers';
import { hold, submit } from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { devices, on, otherPerson, owner, push, turnOn, vapid } from './push-enrolment.helpers';
import { type Answer, assertProof, challengePath, err, mockRoute, signed } from './push-runtime.helpers';
import { registeredMethod, registeredMethods, stubRegisteredMethods } from './upgrade-held-factors.helpers';

const refresh = '/auth/refresh';
const subscription = { endpoint: 'https://push.example.test/42', keys: { p256dh: 'public', auth: 'auth' } };

// Like push-enrolment.spec, replace only the browser's permission and subscription APIs.
// The browser still creates the device key and signs the server's challenges.
async function browser(page: Page, events: string[]) {
  await page.exposeFunction('permissionGranted', () => {
    events.push('permission');
  });
  await page.addInitScript((data) => {
    let permission: NotificationPermission = 'default';
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: class {
        static get permission() {
          return permission;
        }
        static async requestPermission() {
          permission = 'granted';
          await (window as unknown as { permissionGranted: () => Promise<void> }).permissionGranted();
          return permission;
        }
      },
    });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: class {} });
    let subscribed = false;
    const sub = { ...data, toJSON: () => data, unsubscribe: async () => true };
    const registration = {
      pushManager: {
        getSubscription: async () => (subscribed ? sub : null),
        subscribe: async () => {
          subscribed = true;
          return sub;
        },
      },
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        ready: Promise.resolve(registration),
        register: async () => registration,
        getRegistration: async () => registration,
      },
    });
  }, subscription);
}

type Options = {
  json?: ReturnType<typeof jsonSession>;
  accessOnly?: boolean;
  rejectPuts?: 1 | 2;
  refreshError?: Answer;
  elevate?: boolean;
};

async function card(page: Page, options: Options = {}) {
  const events: string[] = [];
  await browser(page, events);
  await installApp(page, { json: !!options.json, settings: { push: { webpush_vapid_public_key: vapid } } });
  await mockRoute(page, '/auth/login', 'POST', () => ({ json: { ...owed, requires_2fa: true } }));
  await mockRoute(page, statePath, 'GET', () => ({ json: { enrollment: 'verify', totp_digits: 6 } }));
  await mockRoute(page, factorPaths.challenge, 'POST', () => ({ json: factorChallenge({ totp_digits: 6 }) }));
  const session = cookieSession();
  if (options.accessOnly) session.cookies = ['app_access'];
  const answer = options.json ?? session;
  await mockRoute(page, factorPaths.totp, 'POST', () => ({ json: answer }));
  await mockRoute(page, '/user/device/key', 'POST', () => ({ status: 201, json: {} }));
  await mockRoute(page, challengePath, 'POST', (_, i) => ({ json: { challenge: `key-${i}` } }));
  let enrolled = false;
  await mockRoute(page, devices, 'GET', () => (enrolled ? owner : otherPerson));
  await stubRegisteredMethods(page, registeredMethods(registeredMethod('totp')));
  await openApp(page, 'approvals');
  await submit(page);
  if (!options.json) await setCookies(page);
  if (options.accessOnly) await page.context().clearCookies({ name: 'app_refresh' });
  const registered = page.waitForResponse((r) => r.url() === `${api}/user/device/key` && r.status() === 201);
  await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
  await (await registered).finished();
  await expect(turnOn(page)).toBeEnabled();

  // Only enrolment traffic from here on, not the sign-in that provisioned the key.
  const refreshes = await mockRoute(page, refresh, 'POST', (request) => {
    const commit = 'upgrade' in request.postDataJSON();
    events.push(commit ? 'upgrade' : 'refresh');
    return options.refreshError ?? { json: cookieSession(commit ? '2' : '1') };
  });
  await mockRoute(page, challengePath, 'POST', (request, i) => {
    expect(new URL(request.url()).origin).toBe(api);
    events.push('challenge');
    return { json: { challenge: `push-${i}` } };
  });
  const puts = await mockRoute(page, push, 'PUT', (_, i) => {
    events.push('PUT');
    if (i < (options.rejectPuts ?? 0)) {
      return {
        status: 401,
        json: { error: { id: 'error.api.request.token.invalid', message: 'Expired access cookie', status: 401 } },
      };
    }
    if (!i && options.elevate) {
      return {
        status: 403,
        json: { error: { id: 'error.2fa.push.step_up_required', message: 'Step-up required', status: 403 } },
        headers: { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2", max_age=90' },
      };
    }
    enrolled = true;
    return { status: 204 };
  });
  return { events, refreshes, puts };
}

async function sessionRequest(request: Request) {
  await expectSession(request);
  expect(request.postDataJSON()).toEqual({});
}

function expectProof(put: Request, index: number) {
  const body = signed(put);
  expect(body).toMatchObject({ subscription, application_server_key: vapid });
  assertProof(body.proof, 'push_enrol', `push-${index}`);
  return String(body.proof).split('.')[2]!;
}

const firstEnrolment = ['permission', 'challenge', 'PUT'];
const afterRefresh = [...firstEnrolment, 'refresh', 'challenge', 'PUT'];

async function expectCookieTraffic(page: Page, traffic: Awaited<ReturnType<typeof card>>, expected: string[]) {
  await waitForRequestsSoFar(page, api);
  const { events, refreshes, puts } = traffic;
  expect(events).toEqual(expected);
  expect(refreshes).toHaveLength(expected.filter((event) => event === 'refresh' || event === 'upgrade').length);
  if (expected.includes('refresh')) await sessionRequest(refreshes[0]!);
  expect(puts).toHaveLength(expected.filter((event) => event === 'PUT').length);
  const signatures = new Set<string>();
  for (const [i, put] of puts.entries()) {
    await expectSession(put);
    signatures.add(expectProof(put, i));
  }
  expect(signatures.size).toBe(puts.length);
}

async function expectFailure(page: Page, before: string, setup = false) {
  if (setup) await expectSetup(page);
  else {
    await expect(page.getByText("We couldn't turn on sign-in approvals.", { exact: true })).toBeVisible();
    await expect(button(page, 'Try again')).toBeEnabled();
  }
  await expect(page).toHaveURL(before);
  await expect(page.getByRole('heading', { name: 'Sign-in approvals' })).toBeVisible();
}

for (const accessOnly of [true, false]) {
  test(`a working access cookie turns on approvals without refreshing (${accessOnly ? 'access only' : 'both cookies'})`, async ({
    page,
  }) => {
    const traffic = await card(page, { accessOnly });
    const release = await hold(page, push);
    try {
      const pending = page.waitForRequest((req) => req.url() === api + push && req.method() === 'PUT');
      await turnOn(page).click();
      await pending;
      await waitForRequestsSoFar(page, api);
      expect(traffic.events).toEqual(['permission', 'challenge']);
    } finally {
      release();
    }
    await expect(page.getByRole('status').filter({ hasText: on })).toBeVisible();
    await expectCookieTraffic(page, traffic, firstEnrolment);
  });
}

test('a 401 PUT waits for one refresh before a fresh challenge, proof and successful PUT', async ({ page }) => {
  const traffic = await card(page, { rejectPuts: 1 });
  const release = await hold(page, refresh);
  try {
    const pending = page.waitForRequest((req) => req.url() === api + refresh && req.method() === 'POST');
    await turnOn(page).click();
    await pending;
    await waitForRequestsSoFar(page, api);
    expect(traffic.events).toEqual(firstEnrolment);
  } finally {
    release();
  }
  await expect(page.getByRole('status').filter({ hasText: on })).toBeVisible();
  await expectCookieTraffic(page, traffic, afterRefresh);
});

test('a second 401 PUT shows the general failure and offers a retry without refreshing again', async ({ page }) => {
  const traffic = await card(page, { rejectPuts: 2 });
  const before = page.url();
  await turnOn(page).click();
  await expectFailure(page, before);
  await expectCookieTraffic(page, traffic, afterRefresh);
});

test('step-up commits the code and repeats enrolment with a new proof but no session refresh', async ({ page }) => {
  const traffic = await card(page, { elevate: true });
  await turnOn(page).click();
  const dialog = page.getByTestId('upgrade-dialog');
  await expect(dialog).toBeVisible();
  await expectCookieTraffic(page, traffic, firstEnrolment);
  await dialog.getByTestId('upgrade-dialog-code').fill('123456');
  // This refusal names no code length, so the dialog waits for the click.
  await dialog.getByTestId('upgrade-dialog-submit').click();
  await expect(page.getByRole('status').filter({ hasText: on })).toBeVisible();
  await expectCookieTraffic(page, traffic, [...firstEnrolment, 'upgrade', 'challenge', 'PUT']);
  const commit = traffic.refreshes[0]!;
  await expectSession(commit);
  expect(commit.postDataJSON()).toHaveProperty('upgrade');
  expect(commit.postData()).toContain('123456');
});

test('another user who signs in in another tab closes the step-up, and nothing more is sent', async ({ page }) => {
  const traffic = await card(page, { elevate: true });
  await turnOn(page).click();
  const dialog = page.getByTestId('upgrade-dialog');
  await expect(dialog).toBeVisible();

  const other = await page.context().newPage();
  await other.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: 'Another tab' }));
  await other.goto(appOrigin);
  await other.evaluate(
    (token) => {
      const key = Object.keys(localStorage).find((name) => name.includes('id_token'));
      if (!key) throw new Error('No ID token in the shared storage');
      localStorage.setItem(key, token);
    },
    jwt({ type: 'id_token', aud: ['test_app_id'], sub: 'another-user' }),
  );

  await expect(dialog).toHaveCount(0);
  // This app shows the card only while signed in.
  await expect(button(page, 'Sign In')).toBeVisible();
  await settled(page);
  await expectCookieTraffic(page, traffic, firstEnrolment);
});

for (const [status, id] of [
  [403, originError],
  [500, 'error.internal'],
  [400, 'error.other'],
] as const) {
  test(`after a 401 PUT, a ${status} refresh stops enrolment and ${status === 403 ? 'explains setup without a retry' : 'offers a retry'}`, async ({
    page,
  }) => {
    const traffic = await card(page, { rejectPuts: 1, refreshError: err(status, id) });
    const before = page.url();
    await turnOn(page).click();
    await expectFailure(page, before, status === 403);
    await expectCookieTraffic(page, traffic, [...firstEnrolment, 'refresh']);
  });
}

for (const status of [204, 401]) {
  test(`a JSON account uses bearer alone and sends no refresh after a ${status} PUT`, async ({ page }) => {
    const json = jsonSession();
    const { events, puts, refreshes } = await card(page, { json, rejectPuts: status === 401 ? 1 : undefined });
    const completed = page.waitForResponse((r) => r.url() === api + push && r.request().method() === 'PUT');
    await turnOn(page).click();
    const reply = await completed;
    expect(reply.status()).toBe(status);
    await reply.finished();
    if (status === 204) await expect(page.getByRole('status').filter({ hasText: on })).toBeVisible();
    else await settled(page);
    await waitForRequestsSoFar(page, api);
    expect(events).toEqual(firstEnrolment);
    expect(refreshes).toHaveLength(0);
    expect(puts).toHaveLength(1);
    expectProof(puts[0]!, 0);
    expect(puts[0]!.headers().authorization).toBe(`Bearer ${json.access_token}`);
    expect(puts[0]!.headers()).not.toHaveProperty('x-passflow-csrf');
  });
}

test('removing the approvals card during a successful PUT sends it once and leaves no page error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const traffic = await card(page);
  const release = await hold(page, push);
  const completed = page.waitForResponse((r) => r.url() === api + push && r.request().method() === 'PUT');
  try {
    const pending = page.waitForRequest((r) => r.url() === api + push && r.method() === 'PUT');
    await turnOn(page).click();
    await pending;
    await button(page, 'Remove card').click();
    await expect(page.getByText('Card removed')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sign-in approvals' })).toHaveCount(0);
  } finally {
    release();
  }
  const reply = await completed;
  expect(reply.status()).toBe(204);
  await reply.finished();
  await settled(page);
  await expectCookieTraffic(page, traffic, firstEnrolment);
  expect(errors).toEqual([]);
});
