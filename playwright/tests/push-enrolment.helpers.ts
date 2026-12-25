import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, successUrl } from './email-verification.helpers';
import { account, address, infoPath, signedIn, upgradePath } from './hosted-page-account.helpers';
import { type Answer, challengePath, enrolDeviceKey, mockRoute } from './push-runtime.helpers';
import settings from './responses/app-settings-default.json';
import { stubRegisteredMethods } from './upgrade-held-factors.helpers';

export const devices = '/v2/user/2fa/trusted-devices';
export const push = '/user/device/push';
export const warning = 'Turning this on stops sign-in approvals for anyone else who uses this browser.';
export const on = 'Sign-in approvals are on in this browser.';
export const turnOn = (page: Page) => page.getByRole('button', { name: 'Turn on', exact: true });
export const turnOff = (page: Page) => page.getByRole('button', { name: 'Turn off', exact: true });
const key = [4, ...Array.from({ length: 64 }, (_, i) => i + 128)];
const otherKey = [...key.slice(0, -1), 42];
export const vapid = Buffer.from(key).toString('base64url');
const here = { id: 'desk', current: true, trusted: true, created_at: '2026-01-01T00:00:00Z' };
const approval = { push_approval: { registered_at: '2026-02-01T00:00:00Z' } };
const elsewhere = { ...here, ...approval, id: 'phone', current: false };
export const owner = { json: { devices: [elsewhere, { ...here, ...approval }] } };
export const otherPerson = { json: { devices: [elsewhere, here] } };
export const upgrade = (available_factors: string[], sign_in_required = false, totp_digits = 6): Answer => ({
  status: 403,
  json: { error: 'upgrade_required', available_factors, sign_in_required, acr_values: '2', max_age: 600, totp_digits },
});
/** What the server sends when no factor can answer: the reason also in the header, and no age. */
export const unanswerable: Answer = {
  status: 403,
  json: { error: 'upgrade_required', available_factors: [], sign_in_required: false, acr_values: '2' },
  headers: { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2"' },
};

type StoredSubscription = { endpoint: string; bytes: number[] | null };

declare global {
  interface Window {
    pushSubscription: (bytes?: number[]) => Promise<StoredSubscription | null>;
    recordUnsubscribe: (url: string) => Promise<boolean>;
  }
}

type Subscription = 'none' | 'matching' | 'foreign' | 'unknown';
type Options = { subscription?: Subscription; list?: Answer; firstPut?: Answer; hosted?: boolean; waitForCard?: boolean };

// A browser has at most one live subscription. Attempts to subscribe under a different
// application key fail until the old subscription has been released.
export async function browser(page: Page, initial: Subscription, grant: () => void) {
  await page.exposeFunction('grantNotifications', grant);
  // The registration outlives the document, including when settings are reopened after cancellation.
  let sequence = 0;
  const create = (bytes: number[] | null) => ({ endpoint: 'https://push.example.test/subscription/' + ++sequence, bytes });
  let active = initial === 'none' ? null : create(initial === 'unknown' ? null : initial === 'foreign' ? otherKey : key);
  const unsubscribed: string[] = [];
  await page.exposeFunction('pushSubscription', (bytes?: number[]) => {
    if (bytes) active ??= create(bytes);
    return active;
  });
  await page.exposeFunction('recordUnsubscribe', (url: string) => {
    unsubscribed.push(url);
    if (active?.endpoint !== url) return false;
    active = null;
    return true;
  });
  await page.addInitScript((initial) => {
    let permission: NotificationPermission = initial === 'none' ? 'default' : 'granted';
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: class {
        static get permission() {
          return permission;
        }
        static async requestPermission() {
          await (window as Window & { grantNotifications?: () => Promise<void> }).grantNotifications?.();
          permission = 'granted';
          return permission;
        }
      },
    });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: class {} });
    async function subscription(requested?: number[]) {
      const active = await window.pushSubscription(requested);
      if (!active) return null;
      const { endpoint, bytes } = active;
      if (requested && bytes && String(bytes) !== String(requested)) {
        throw new DOMException('Subscription uses another key', 'InvalidStateError');
      }
      const data = {
        endpoint,
        keys: { p256dh: 'public-key', auth: 'auth-key' },
      };
      return {
        ...data,
        options: { userVisibleOnly: true, applicationServerKey: bytes ? new Uint8Array(bytes).buffer : null },
        toJSON: () => data,
        unsubscribe: () => window.recordUnsubscribe(endpoint),
      };
    }
    const registration = {
      pushManager: {
        getSubscription: () => subscription(),
        subscribe({ applicationServerKey }: { applicationServerKey: Uint8Array }) {
          return subscription(Array.from(new Uint8Array(applicationServerKey)));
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
  }, initial);
  return unsubscribed;
}

/** The app key the browser's subscription was made with. */
export const subscribedKey = async (page: Page) =>
  Buffer.from((await page.evaluate(() => window.pushSubscription()))?.bytes ?? []).toString('base64url');

// Read through the browser API, not the card's view of the subscription.
export const endpoint = (page: Page) =>
  page.evaluate(async () => {
    const manager = (await navigator.serviceWorker.ready).pushManager;
    return (await manager.getSubscription())?.endpoint ?? null;
  });

export const subscribeElsewhere = (page: Page) =>
  page.evaluate(async (bytes) => {
    const manager = (await navigator.serviceWorker.ready).pushManager;
    await manager.subscribe({ userVisibleOnly: true, applicationServerKey: new Uint8Array(bytes) });
  }, otherKey);

export async function pushPage(page: Page, options: Options = {}) {
  const hosted = options.hosted ?? true;
  const initial = options.subscription ?? 'none';
  if (!hosted || initial === 'none' || initial === 'foreign') await enrolDeviceKey(page);
  const api = hosted ? await account(page) : undefined;
  if (!hosted) await mockRoute(page, infoPath, 'POST', () => signedIn());
  const state = {
    list: options.list ?? owner,
    permission: undefined as Answer | undefined,
    atProof: new Map<number, Answer>(),
  };
  const unsubscribed = await browser(page, initial, () => {
    if (api && state.permission) api.state.answer = state.permission;
  });
  await mockRoute(page, '/app/settings', 'GET', (req) => ({
    json: {
      ...settings,
      id: req.headers()['x-passflow-clientid'],
      active: true,
      pkce_enabled: false,
      force_passwordless_login: false,
      defaults: { redirect: successUrl },
      push: { webpush_vapid_public_key: vapid },
    },
  }));
  const proofs = await mockRoute(page, challengePath, 'POST', (_, i) => {
    const answer = state.atProof.get(i);
    if (api && answer) api.state.answer = answer;
    return { json: { challenge: 'proof-' + i } };
  });
  const puts = await mockRoute(page, push, 'PUT', (_, i) => {
    if (i === 0 && options.firstPut) return options.firstPut;
    state.list = owner;
    return { status: 204 };
  });
  const lists = await mockRoute(page, devices, 'GET', () => state.list);
  const deletes: string[] = [];
  await page.route(
    (url) => url.pathname.startsWith(devices + '/'),
    (route) => {
      const request = route.request();
      if (request.method() !== 'OPTIONS') {
        deletes.push(request.method() + ' ' + new URL(request.url()).pathname);
        state.list = otherPerson;
      }
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': appOrigin,
          'access-control-allow-credentials': 'true',
          'access-control-allow-methods': 'DELETE, OPTIONS',
          'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
        },
      });
    },
  );
  await stubRegisteredMethods(page);
  const commits = await mockRoute(page, upgradePath, 'POST', () => {
    if (api) api.state.answer = signedIn('person-one', '2');
    return { status: 204 };
  });
  const events: string[] = [];
  const documents: string[] = [];
  page.on('request', (req) => {
    if (req.isNavigationRequest()) documents.push(req.url());
    const path = new URL(req.url()).pathname;
    if (req.method() !== 'OPTIONS' && [infoPath, upgradePath, challengePath, push].includes(path)) events.push(path);
  });
  const url = hosted ? address('push-enrolment') : appOrigin + '/push/enrol';
  await page.goto(url);
  if (options.waitForCard !== false) await expect(page.getByRole('heading', { name: 'Sign-in approvals' })).toBeVisible();
  return { api, state, proofs, puts, lists, deletes, commits, events, documents, unsubscribed, url };
}

export async function hostedPush(page: Page, options: Options = {}) {
  const card = await pushPage(page, options);
  if (!card.api) throw Error('Expected a hosted fixture');
  return { ...card, api: card.api };
}
