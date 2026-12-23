import type { Page, Request } from '@playwright/test';
import { expect } from '../fixture';
import {
  account, accountApp, address, changes, expectForcedForm, expectHeaders, guardAction, pageApp, signedIn, test,
} from './hosted-page-account.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { type Answer, challengePath, enrolDeviceKey, mockRoute } from './push-runtime.helpers';
import settings from './responses/app-settings-default.json';

const vapid = Buffer.from([4, ...Array.from({ length: 64 }, (_, i) => i + 128)]).toString('base64url');
const devices = '/v2/user/2fa/trusted-devices';
const push = '/user/device/push';
const turn = (page: Page, action: 'Turn on' | 'Turn off') => page.getByRole('button', { name: action, exact: true });

type PushBrowser = Window & {
  grantPermission: () => Promise<void>;
  subscriptionChanged: (active: boolean) => Promise<void>;
};

// Keep browser changes observable even if signing out replaces the document.
async function browserPush(page: Page, enrolled: boolean, onPermission: () => void) {
  const subscriptions: boolean[] = [];
  await page.exposeFunction('grantPermission', onPermission);
  await page.exposeFunction('subscriptionChanged', (active: boolean) => {
    subscriptions.push(active);
  });
  await page.addInitScript((enrolled) => {
    const browser = window as unknown as PushBrowser;
    let active = enrolled;
    let permission: NotificationPermission = enrolled ? 'granted' : 'default';
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: class {
        static get permission() { return permission; }
        static async requestPermission() {
          await browser.grantPermission();
          permission = 'granted';
          return permission;
        }
      },
    });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: class {} });
    const data = { endpoint: 'https://push.example.test/42', keys: { p256dh: 'public-key', auth: 'auth-key' } };
    const subscription = {
      ...data,
      toJSON: () => data,
      async unsubscribe() {
        active = false;
        await browser.subscriptionChanged(active);
        return true;
      },
    };
    const registration = {
      pushManager: {
        getSubscription: async () => active ? subscription : null,
        async subscribe() {
          active = true;
          await browser.subscriptionChanged(active);
          return subscription;
        },
      },
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        ready: Promise.resolve(registration),
        getRegistration: async () => registration,
        register: async () => registration,
      },
    });
  }, enrolled);
  return subscriptions;
}

async function approvals(
  page: Page,
  { enrolled = false, withApp = true, putAnswer = { status: 204 } }: {
    enrolled?: boolean;
    withApp?: boolean;
    putAnswer?: Answer;
  } = {},
) {
  const initial = signedIn();
  const api = await account(page, withApp ? initial : { json: { ...initial.json, app_id: undefined } });
  const change: { atPermission?: Answer; atLookup?: Answer } = {};
  const subscriptions = await browserPush(page, enrolled, () => {
    if (change.atPermission) api.state.answer = change.atPermission;
  });
  const settingsReads = await mockRoute(page, '/app/settings', 'GET', (request) => {
    const id = request.headers()['x-passflow-clientid'];
    return {
      json: {
        ...settings, id, active: true, force_passwordless_login: false,
        // Without an account app, even a configured page app must not be used as a fallback.
        push: id === accountApp || !withApp ? { webpush_vapid_public_key: vapid } : {},
      },
    };
  });
  const challenges = await mockRoute(page, challengePath, 'POST', () => ({ json: { challenge: 'approval-key' } }));
  const puts = await mockRoute(page, push, 'PUT', () => putAnswer);
  const lookups = await mockRoute(page, devices, 'GET', () => {
    if (change.atLookup) api.state.answer = change.atLookup;
    return {
      json: {
        devices: [{
          id: 'here', current: true, trusted: true, user_agent: 'Chrome',
          created_at: '2026-11-01T00:00:00Z', expires_at: '2099-01-01T00:00:00Z',
          push_approval: { registered_at: '2026-12-01T00:00:00Z' },
        }],
      },
    };
  });
  const deletes: Request[] = [];
  await page.route((url) => url.pathname.startsWith(devices + '/'), (route) => {
    deletes.push(route.request());
    return route.fulfill({ status: 204 });
  });
  await page.goto(address('push-enrolment'));
  await expect(page.getByRole('heading', { name: 'Sign-in approvals' })).toBeVisible();
  return {
    api, change, settingsReads, challenges, puts, lookups, subscriptions,
    expectUnchanged() {
      expect(puts).toHaveLength(0);
      expect(deletes).toHaveLength(0);
      expect(subscriptions).toEqual([]);
    },
  };
}

// REQ-push
test('Turn on uses the account app for settings, challenge and registration', async ({ page }) => {
  await enrolDeviceKey(page);
  const state = await approvals(page);
  await turn(page, 'Turn on').click();
  await expect(page.getByRole('status')).toContainText('Sign-in approvals are on in this browser.');

  const settingsForKey = state.settingsReads.filter((r) => r.headers()['x-passflow-clientid'] === accountApp);
  expect(settingsForKey).toHaveLength(1);
  expect(state.challenges).toHaveLength(1);
  expect(state.puts).toHaveLength(1);
  for (const request of [...settingsForKey, ...state.challenges, ...state.puts]) expectHeaders(request, accountApp);
  expect(state.puts[0]?.postDataJSON()).toMatchObject({ application_server_key: vapid });
  expect(state.subscriptions).toEqual([true]);
});

// REQ-expired
test('A push challenge requiring fresh sign-in opens the form once without a factor dialog', async ({ page }) => {
  await enrolDeviceKey(page);
  const putAnswer = {
    status: 403,
    json: { available_factors: [], error: 'upgrade_required', sign_in_required: true },
  };
  const state = await approvals(page, { putAnswer });
  const from = page.url();

  // The full load would hide a chooser that flashed in the original document.
  let opened = false;
  await page.exposeFunction('factorDialogOpened', () => {
    opened = true;
  });
  await page.evaluate(() => {
    const selector = '[data-testid="upgrade-dialog"]';
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) {
            (window as Window & { factorDialogOpened?: () => void }).factorDialogOpened?.();
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  });

  await turn(page, 'Turn on').click();
  await expectForcedForm(page, state.api.documents, from);
  expect(new URL(page.url()).searchParams.get('appid')).toBe(pageApp);
  expect(state.puts).toHaveLength(1);
  expect(opened).toBe(false);
  await expect(page.getByTestId('upgrade-dialog')).toHaveCount(0);
});

// REQ-push
test('Without an account app, approvals are unavailable', async ({ page }) => {
  const state = await approvals(page, { withApp: false });
  await expect(page.getByText("Sign-in approvals aren't set up. Contact customer support.", { exact: true })).toBeVisible();
  await expect(turn(page, 'Turn on')).toHaveCount(0);
  await waitForRequestsSoFar(page);
  expect(state.challenges).toHaveLength(0);
  state.expectUnchanged();
});

// REQ-person
for (const action of ['Turn on', 'Turn off'] as const) {
  for (const { name, answer } of changes) {
    test(`${action} stops when ${name}`, async ({ page }) => {
      const state = await approvals(page, { enrolled: action === 'Turn off' });
      await expect(turn(page, action)).toBeEnabled();
      const expectStopped = await guardAction(page, state.api, answer);
      if (action === 'Turn on') state.change.atPermission = answer;
      else state.api.state.answer = answer;
      await turn(page, action).click();

      await expectStopped();
      state.expectUnchanged();
    });
  }
}

// REQ-person
for (const { name, answer } of changes.filter(({ answer }) => answer.status !== 401)) {
  test(`Turn off never requests the device list when ${name}`, async ({ page }) => {
    const state = await approvals(page, { enrolled: true });
    await expect(turn(page, 'Turn off')).toBeEnabled();
    const expectStopped = await guardAction(page, state.api, answer);
    state.api.state.answer = answer;

    await turn(page, 'Turn off').click();
    await expectStopped();
    expect(state.lookups).toHaveLength(0);
    state.expectUnchanged();
  });
}

// REQ-person
test('Turn off rechecks the person after the device lookup', async ({ page }) => {
  const state = await approvals(page, { enrolled: true });
  await expect(turn(page, 'Turn off')).toBeEnabled();
  const changed = signedIn('person-two');
  const expectStopped = await guardAction(page, state.api, changed);
  state.change.atLookup = changed;
  const before = state.lookups.length;
  await turn(page, 'Turn off').click();

  await expectStopped();
  expect(state.lookups.length).toBeGreaterThan(before);
  state.expectUnchanged();
});
