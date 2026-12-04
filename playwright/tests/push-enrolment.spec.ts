import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, jwt, successUrl } from './email-verification.helpers';
import appSettings from './responses/app-settings-default.json';
import { type Answer, assertProof, challengePath, enrolDeviceKey, err, mockRoute, signed } from './push-runtime.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });
const sub = { endpoint: 'https://push.example.test/subscriptions/42', keys: { p256dh: 'p256dh-key', auth: 'auth-key' } };
const vapidBytes = [4, ...Array.from({ length: 64 }, (_, i) => i + 128)];
const vapid = Buffer.from(vapidBytes).toString('base64url');
const enrolled = 'This browser gets sign-in requests.';
const off = "Sign-in approvals aren't turned on for this app.";
const cannot = "This browser can't be set up for sign-in approvals. Sign out, sign in again, then try again.";
const blocked = 'Notifications are blocked for this site. Allow them in your browser settings, then try again.';
const generic = "We couldn't turn on sign-in approvals. Try again.";
const turnOn = (page: Page) => page.getByRole('button', { name: 'Turn on', exact: true });
type BrowserState = 'supported' | 'no-push' | 'blocked' | 'deny-permission' | 'existing' | 'subscribe-fails';
type BrowserCalls = {
  permission: number;
  registered: string[];
  subscriptions: { userVisibleOnly: boolean; key: number[] }[];
};
async function stubBrowser(page: Page, state: BrowserState) {
  await page.addInitScript(
    ({ state, sub }) => {
      const calls: BrowserCalls = { permission: 0, registered: [], subscriptions: [] };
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
      const subscription = { ...sub, toJSON: () => sub };
      const registration = {
        pushManager: {
          getSubscription: async () => (state === 'existing' ? subscription : null),
          subscribe: async (options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => {
            calls.subscriptions.push({
              userVisibleOnly: options.userVisibleOnly,
              key: Array.from(new Uint8Array(options.applicationServerKey)),
            });
            if (state === 'subscribe-fails') throw new Error('subscription refused');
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
const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { pushBrowserCalls: BrowserCalls }).pushBrowserCalls);
async function setup(page: Page, answers: Answer[], state: BrowserState = 'supported', pushEnabled = true) {
  const session = await enrolDeviceKey(page);
  await stubBrowser(page, state);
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
test('REQ-5 Turn on registers the worker, subscribes with the decoded VAPID key and enrols', async ({ page }) => {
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
  [400, 'error.2fa.push.email_required', 'Verify your email address first. We email you if a sign-in is refused.'],
  [400, 'error.2fa.push.subscription_invalid', generic],
  [
    409,
    'error.2fa.push.device_limit',
    'Sign-in approvals are on in 10 browsers, the most allowed. Turn them off in one, then try again.',
  ],
  [501, 'error.2fa.push.not_configured', off],
  [429, 'rate', 'Too many tries. Wait a minute, then try again.'],
  [500, 'unknown', generic],
] as const) {
  test(`REQ-5 PUT ${status} ${id} shows its message`, async ({ page }) => {
    const { puts } = await setup(page, [err(status, id)]);
    await turnOn(page).click();
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    expect(puts).toHaveLength(1);
    await expect(page.getByText(enrolled, { exact: true })).toHaveCount(0);
  });
}
for (const [state, enabled, click, message] of [
  ['no-push', true, false, "This browser can't receive sign-in requests."],
  ['supported', false, false, off],
  ['existing', true, false, enrolled],
  ['blocked', true, false, blocked],
  ['deny-permission', true, true, blocked],
  ['subscribe-fails', true, true, "Your browser couldn't turn on notifications. Try again."],
] as const) {
  test(`REQ-5 ${state}, app push ${enabled}: ${message}`, async ({ page }) => {
    const { challenges, puts } = await setup(page, [], state, enabled);
    if (click) await turnOn(page).click();
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(turnOn(page)).toHaveCount(0);
    expect(challenges).toEqual([]);
    expect(puts).toEqual([]);
    if (message === blocked) expect((await calls(page)).subscriptions).toEqual([]);
  });
}
test('Turn on again registers an enrolled browser once more', async ({ page }) => {
  const { challenges, puts } = await setup(page, [{ status: 204 }], 'existing');
  await expect(page.getByRole('status')).toContainText(enrolled);
  expect(puts).toHaveLength(0);
  await page.getByRole('button', { name: 'Turn on again', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(enrolled);
  await expect(page.getByRole('button', { name: 'Turn on again', exact: true })).toBeEnabled();
  expect(challenges).toHaveLength(1);
  expect(puts).toHaveLength(1);
  expect((await calls(page)).subscriptions).toEqual([{ userVisibleOnly: true, key: vapidBytes }]);
});
const stepUp: Answer = {
  ...err(403, 'error.2fa.push.step_up_required'),
  headers: { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2", max_age=600' },
};
for (const outcome of ['enrolled', 'still-needs-step-up', 'cancelled']) {
  test('REQ-6 elevation: ' + outcome, async ({ page }) => {
    const { challenges, puts } = await setup(page, [stepUp, outcome === 'still-needs-step-up' ? stepUp : { status: 204 }]);
    const now = Math.floor(Date.now() / 1000);
    const accessToken = jwt({ type: 'access', scopes: ['openid', 'email'], acr: '2', auth_time: now });
    const commits = await mockRoute(page, '/auth/refresh', 'POST', () => ({
      json: { access_token: accessToken, refresh_token: jwt({ type: 'refresh', iat: now }) },
    }));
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
