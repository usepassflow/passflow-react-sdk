import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, jwt, successUrl } from './email-verification.helpers';
import { corsHeaders } from './enrollment-contract.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import appSettings from './responses/app-settings-default.json';
import { type Answer, assertProof, challengePath, enrolDeviceKey, err, mockRoute, signed } from './push-runtime.helpers';
import { stubRegisteredMethods } from './upgrade-held-factors.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });
const sub = { endpoint: 'https://push.example.test/subscriptions/42', keys: { p256dh: 'p256dh-key', auth: 'auth-key' } };
const vapidBytes = [4, ...Array.from({ length: 64 }, (_, i) => i + 128)];
const vapid = Buffer.from(vapidBytes).toString('base64url');
const enrolled = 'Sign-in approvals are on in this browser.';
const off = "Sign-in approvals aren't set up. Contact customer support.";
const cannot = "We couldn't turn on sign-in approvals in this browser. Sign out and back in, then try again.";
const blocked = 'This browser blocks notifications for this site. Allow them in the browser settings, then try again.';
const generic = "We couldn't turn on sign-in approvals.";
const turnOn = (page: Page) => page.getByRole('button', { name: 'Turn on', exact: true });
type BrowserState = 'supported' | 'no-push' | 'blocked' | 'deny-permission' | 'existing' | 'subscribe-fails';
type BrowserCalls = {
  permission: number;
  unsubscribed: number;
  registered: string[];
  subscriptions: { userVisibleOnly: boolean; key: number[] }[];
};
async function stubBrowser(page: Page, state: BrowserState) {
  await page.addInitScript(
    ({ state, sub }) => {
      const calls: BrowserCalls = { permission: 0, unsubscribed: 0, registered: [], subscriptions: [] };
      Object.assign(window, { pushBrowserCalls: calls });
      if (state === 'no-push') {
        Reflect.deleteProperty(window, 'PushManager');
        return;
      }
      let permission: NotificationPermission = state === 'blocked' ? 'denied' : state === 'existing' ? 'granted' : 'default';
      Object.defineProperty(window, 'Notification', {
        configurable: true,
        value: class {
          static get permission() {
            return permission;
          }
          static async requestPermission() {
            calls.permission++;
            permission = state === 'deny-permission' ? 'denied' : 'granted';
            return permission;
          }
        },
      });
      Object.defineProperty(window, 'PushManager', { configurable: true, value: class {} });
      let subscribed = state === 'existing';
      const subscription = {
        ...sub,
        toJSON: () => sub,
        unsubscribe: async () => {
          calls.unsubscribed++;
          subscribed = false;
          return true;
        },
      };
      const registration = {
        pushManager: {
          getSubscription: async () => (subscribed ? subscription : null),
          subscribe: async (options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => {
            calls.subscriptions.push({
              userVisibleOnly: options.userVisibleOnly,
              key: Array.from(new Uint8Array(options.applicationServerKey)),
            });
            if (state === 'subscribe-fails') throw new Error('subscription refused');
            subscribed = true;
            return subscription;
          },
        },
      };
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          getRegistration: async () => registration,
          ready: Promise.resolve(registration),
          register: async (url: string) => {
            calls.registered.push(url);
            return registration;
          },
        },
      });
    },
    { state, sub },
  );
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as { pushBrowserCalls: BrowserCalls }).pushBrowserCalls);
async function setup(page: Page, answers: Answer[], state: BrowserState = 'supported', pushEnabled = true) {
  const session = await enrolDeviceKey(page);
  await stubBrowser(page, state);
  await mockRoute(page, devicesPath, 'GET', () => ({
    json: { devices: [serverDevice('here', chromeMac, { current: true, push_approval: pushOn })] },
  }));
  const settings = await mockRoute(page, '/app/settings', 'GET', () => ({
    json: {
      ...appSettings,
      active: true,
      pkce_enabled: false,
      defaults: { redirect: successUrl },
      push: pushEnabled ? { webpush_vapid_public_key: vapid } : {},
    },
  }));
  const challenges = await mockRoute(page, challengePath, 'POST', (_req, i) => ({ json: { challenge: 'enrol-' + i } }));
  const puts = await mockRoute(page, '/user/device/push', 'PUT', (req, i) => {
    const body = signed(req);
    expect(body).toEqual({ subscription: sub, application_server_key: vapid, proof: expect.any(String) });
    assertProof(body.proof, 'push_enrol', 'enrol-' + i);
    // A successful elevation may have replaced the access token on the second attempt.
    if (i === 0) expect(req.headers().authorization).toBe('Bearer ' + session.access_token);
    else expect(req.headers().authorization).toMatch(/^Bearer \S+$/);
    if (!answers[i]) throw Error('Unexpected enrolment attempt ' + (i + 1));
    return answers[i];
  });
  await page.goto(appOrigin + '/push/enrol');
  await expect(page.getByRole('heading', { name: 'Sign-in approvals' })).toBeVisible();
  return { settings, challenges, puts };
}
test('Turn on registers the worker, subscribes with the decoded VAPID key and enrols', async ({ page }) => {
  const { settings, challenges, puts } = await setup(page, [{ status: 204 }]);
  await expect(turnOn(page)).toBeEnabled();
  expect(settings.length).toBeGreaterThan(0);
  expect(puts).toHaveLength(0);
  await turnOn(page).click();
  await expect(page.getByRole('status')).toContainText(enrolled);
  expect(challenges).toHaveLength(1);
  expect(puts).toHaveLength(1);
  expect(await calls(page)).toEqual({
    permission: 1,
    unsubscribed: 0,
    registered: ['/passflow-push-sw.js?approval=/push/push-approval'],
    subscriptions: [{ userVisibleOnly: true, key: vapidBytes }],
  });
});
for (const [status, id, message] of [
  [400, 'error.2fa.method.not_enabled', off],
  [400, 'error.device.id.required', cannot],
  [400, 'error.device.key.required', cannot],
  [400, 'error.device.proof.invalid', cannot],
  [401, 'error.device.key.reused', cannot],
  [400, 'error.2fa.push.email_required', 'Verify your email first. We email you if you refuse a sign-in.'],
  [400, 'error.2fa.push.subscription.invalid', generic],
  [
    409,
    'error.2fa.push.device_limit',
    'The sign-in approval screen already opens in 10 browsers, the most allowed. Turn off sign-in approvals in one of those browsers to use this one.',
  ],
  [501, 'error.2fa.push.not_configured', off],
  [429, 'rate', 'Too many tries. Wait a minute, then try again.'],
  [500, 'unknown', generic],
] as const) {
  test(`PUT ${status} ${id} shows its message`, async ({ page }) => {
    const { puts } = await setup(page, [err(status, id)]);
    await turnOn(page).click();
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    expect(puts).toHaveLength(1);
    await expect(page.getByText(enrolled, { exact: true })).toHaveCount(0);
  });
}
for (const [state, enabled, click, message] of [
  ['no-push', true, false, "This browser doesn't support sign-in approvals."],
  ['supported', false, false, off],
  ['existing', true, false, enrolled],
  ['blocked', true, false, blocked],
  ['deny-permission', true, true, blocked],
  ['subscribe-fails', true, true, "This browser couldn't turn on notifications."],
] as const) {
  test(`${state}, app push ${enabled}: ${message}`, async ({ page }) => {
    const { challenges, puts } = await setup(page, [], state, enabled);
    if (click) await turnOn(page).click();
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(turnOn(page)).toHaveCount(0);
    expect(challenges).toEqual([]);
    expect(puts).toEqual([]);
    if (message === blocked) expect((await calls(page)).subscriptions).toEqual([]);
  });
}
test('Signing out in another tab while approvals are turned on takes the card away quietly', async ({ page, context }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await setup(page, []);
  let answerPut = () => {};
  const held = new Promise<void>((resolve) => {
    answerPut = resolve;
  });
  let puts = 0;
  await page.route('**/user/device/push', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    puts += 1;
    await held;
    await route.fulfill({ status: 204, headers: corsHeaders });
  });
  await turnOn(page).click();
  await expect.poll(() => puts).toBe(1);

  const otherTab = await context.newPage();
  await otherTab.route('**/app/settings', (route) =>
    route.fulfill({ json: { ...appSettings, active: true, pkce_enabled: false, defaults: { redirect: successUrl } } }),
  );
  await otherTab.route('**/user/logout', (route) => route.fulfill({ json: {} }));
  await otherTab.goto(appOrigin + '/in-app');
  await otherTab.getByRole('button', { name: /mailbox@example\.com/ }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign-in approvals' })).toHaveCount(0);

  const answered = page.waitForResponse('**/user/device/push');
  answerPut();
  await (await answered).finished();
  await waitForRequestsSoFar(page);
  expect(puts).toBe(1);
  expect(errors).toEqual([]);
});
test('Set up again registers an enrolled browser once more', async ({ page }) => {
  const { challenges, puts } = await setup(page, [{ status: 204 }], 'existing');
  await expect(page.getByRole('status')).toContainText(enrolled);
  expect(puts).toHaveLength(0);
  await page.getByRole('button', { name: 'Set up again', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(enrolled);
  await expect(page.getByRole('button', { name: 'Set up again', exact: true })).toBeEnabled();
  expect(challenges).toHaveLength(1);
  expect(puts).toHaveLength(1);
  expect((await calls(page)).subscriptions).toEqual([{ userVisibleOnly: true, key: vapidBytes }]);
});
const stepUp: Answer = {
  ...err(403, 'error.2fa.push.step_up_required'),
  headers: { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2", max_age=600' },
};
for (const outcome of ['enrolled', 'still-needs-step-up', 'cancelled']) {
  test('elevation: ' + outcome, async ({ page }) => {
    const { challenges, puts } = await setup(page, [stepUp, outcome === 'still-needs-step-up' ? stepUp : { status: 204 }]);
    const now = Math.floor(Date.now() / 1000);
    const accessToken = jwt({ type: 'access', scopes: ['openid', 'email'], acr: '2', auth_time: now });
    const commits = await mockRoute(page, '/auth/refresh', 'POST', () => ({
      json: { access_token: accessToken, refresh_token: jwt({ type: 'refresh', iat: now }) },
    }));
    // The challenge names no factors, so the dialog offers the ones the server lists for the user.
    await stubRegisteredMethods(page);
    await turnOn(page).click();
    const dialog = page.getByTestId('upgrade-dialog');
    await expect(dialog).toBeVisible();
    expect(challenges).toHaveLength(1);
    expect(puts).toHaveLength(1);
    expect(commits).toHaveLength(0);

    if (outcome === 'cancelled') {
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    } else {
      const alternatives = dialog.getByTestId('upgrade-dialog-alternatives');
      if (await alternatives.isVisible()) {
        await alternatives.click();
        await dialog.getByTestId('upgrade-dialog-factor-totp').click();
      }
      await dialog.getByTestId('upgrade-dialog-code').fill('123456');
      await dialog.getByTestId('upgrade-dialog-submit').click();
    }

    if (outcome === 'enrolled') await expect(page.getByRole('status')).toContainText(enrolled);
    else await expect(page.getByRole('button', { name: "Confirm it's you", exact: true })).toBeVisible();
    expect(challenges).toHaveLength(outcome === 'cancelled' ? 1 : 2);
    expect(puts).toHaveLength(outcome === 'cancelled' ? 1 : 2);
    expect(commits).toHaveLength(outcome === 'cancelled' ? 0 : 1);
    if (outcome !== 'cancelled') {
      const commit = commits[0];
      const retry = puts[1];
      if (!commit || !retry) throw Error('Missing elevation commit or enrolment retry');
      expect(commit.postData()).toContain('"123456"');
      expect(retry.headers().authorization).toBe('Bearer ' + accessToken);
    }
  });
}

const devicesPath = '/v2/user/2fa/trusted-devices';
const chromeMac =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const safariIos =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const pushOn = { registered_at: '2026-12-01T00:00:00Z' };
const turnOffFailed = "We couldn't turn off sign-in approvals. Try again.";
const serverDevice = (id: string, userAgent: string, extra: object = {}) => ({
  id,
  user_agent: userAgent,
  trusted: true,
  created_at: '2026-11-01T00:00:00Z',
  expires_at: '2027-01-01T00:00:00Z',
  current: false,
  ...extra,
});

/** Serves the trusted-device list and answers each push turn-off with `offAnswer`. */
async function devicesApi(page: Page, devices: object[], offAnswer: Answer = { status: 204 }) {
  const lists = await mockRoute(page, devicesPath, 'GET', () => ({ json: { devices } }));
  const offs: string[] = [];
  for (const device of devices as { id: string }[]) {
    await mockRoute(page, `${devicesPath}/${device.id}/push`, 'DELETE', () => {
      offs.push(device.id);
      return offAnswer;
    });
  }
  return { lists, offs };
}

test('Turn off that the server refuses keeps this browser on and says so', async ({ page }) => {
  await setup(page, [], 'existing');
  const { offs } = await devicesApi(
    page,
    [serverDevice('here', chromeMac, { current: true, push_approval: pushOn })],
    err(500, 'error.server'),
  );

  await page.getByRole('button', { name: 'Turn off', exact: true }).click();

  await expect(page.getByRole('alert')).toHaveText(turnOffFailed);
  await expect(page.getByRole('status')).toContainText(enrolled);
  await expect(page.getByText('Test diagnostic')).toHaveCount(0);
  expect(offs).toEqual(['here']);
  expect((await calls(page)).unsubscribed).toBe(0);
});

test('At the device limit, turning approvals off in a listed browser lets this one turn on', async ({ page }) => {
  const { puts } = await setup(page, [err(409, 'error.2fa.push.device_limit'), { status: 204 }]);
  const { offs } = await devicesApi(page, [
    serverDevice('mac', chromeMac, { push_approval: pushOn }),
    serverDevice('phone', safariIos, { push_approval: pushOn }),
    serverDevice('plain', chromeMac),
  ]);

  await turnOn(page).click();
  const list = page.getByRole('list', { name: 'Browsers with sign-in approvals' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('status')).toContainText(
    'The sign-in approval screen already opens in 10 browsers, the most allowed. Turn off sign-in approvals in one of those browsers to use this one.',
  );

  await page.getByRole('button', { name: 'Turn off Safari, iOS, Last seen Nov 1, 2026', exact: true }).click();
  await expect(turnOn(page)).toBeEnabled();
  expect(offs).toEqual(['phone']);

  await turnOn(page).click();
  await expect(page.getByRole('status')).toContainText(enrolled);
  expect(puts).toHaveLength(2);
});

test('At the device limit, a refused turn-off keeps the list and says so', async ({ page }) => {
  await setup(page, [err(409, 'error.2fa.push.device_limit')]);
  const { offs } = await devicesApi(
    page,
    [serverDevice('phone', safariIos, { push_approval: pushOn })],
    err(500, 'error.server'),
  );

  await turnOn(page).click();
  await page.getByRole('button', { name: 'Turn off Safari, iOS, Last seen Nov 1, 2026', exact: true }).click();

  await expect(page.getByRole('alert')).toHaveText(turnOffFailed);
  await expect(page.getByRole('button', { name: 'Turn off Safari, iOS, Last seen Nov 1, 2026', exact: true })).toBeEnabled();
  expect(offs).toEqual(['phone']);
});
