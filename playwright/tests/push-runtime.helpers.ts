import { createHash } from 'node:crypto';
import type { Page, Request, Route } from '@playwright/test';
import { expect } from '../fixture';
import { expectSignedIn, tokens } from './email-verification.helpers';
import {
  appOrigin,
  corsHeaders,
  installEnrollmentBoundary,
  factorPaths,
  onState,
  onFactorPost,
} from './enrollment-contract.helpers';
import { fillCredentials } from './passwordless-approval.helpers';

export const challengePath = '/auth/device/challenge';
export const proofHash = (id: string, number = '') =>
  createHash('sha256')
    .update(id + '\n' + number)
    .digest('base64url');
export function assertProof(value: unknown, use: string, jti: string) {
  expect(typeof value).toBe('string');
  const parts = String(value).split('.');
  expect(parts).toHaveLength(3);
  expect(parts[2]).not.toBe('');
  const payload = parts[1];
  if (payload === undefined) throw Error('Missing proof payload');
  expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toMatchObject({ use, jti });
}
export const signed = (request: Request) => {
  expect(request.headers()['x-passflow-deviceid']).toBeTruthy();
  return request.postDataJSON() as Record<string, unknown>;
};
export type Answer = { status?: number; json?: object; headers?: Record<string, string> };
export const err = (status: number, id: string, fields: object = {}): Answer => ({
  status,
  json: { error: { status, id, message: 'Test diagnostic', time: '2030-01-01T00:00:00Z', location: '' }, ...fields },
});
export async function mockRoute(page: Page, path: string, method: string, answer: (req: Request, index: number) => Answer) {
  const seen: Request[] = [];
  await page.route(
    (url) => url.pathname === path,
    async (route: Route) => {
      const req = route.request();
      const headers = {
        ...corsHeaders,
        'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'access-control-allow-headers': req.headers()['access-control-request-headers'] ?? '*',
        'access-control-expose-headers': 'WWW-Authenticate, retry-after',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      expect(req.method()).toBe(method);
      const reply = answer(req, seen.push(req) - 1);
      await route.fulfill({ ...reply, headers: { ...headers, ...reply.headers } });
    },
  );
  return seen;
}
export async function factorBoundary(page: Page) {
  // Page-level fixtures take precedence. Never let a missing API fixture contact a real backend.
  await page.context().route(
    (url) => /^https?:$/.test(url.protocol) && url.origin !== appOrigin,
    (route) => route.abort(),
  );
  const { tfaToken } = await installEnrollmentBoundary(page);
  await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', totp_digits: 6 } }));
  await mockRoute(page, challengePath, 'POST', (_req, i) => ({ json: { challenge: 'key-' + i } }));
  await page.route(
    (url) => url.pathname === '/user/device/key',
    (route) =>
      route.fulfill({
        status: route.request().method() === 'OPTIONS' ? 204 : 201,
        headers: {
          ...corsHeaders,
          'access-control-allow-methods': 'POST, PUT, OPTIONS',
          'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*',
        },
        ...(route.request().method() === 'OPTIONS' ? {} : { json: {} }),
      }),
  );
  return tfaToken;
}
export async function startPushLogin(page: Page, search = '') {
  await page.goto(appOrigin + '/push/signin' + search);
  await fillCredentials(page);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/push/two-factor-verify');
}
export async function enrolDeviceKey(page: Page) {
  await factorBoundary(page);
  const answer = tokens();
  await onFactorPost(page, factorPaths.totp, (route) => route.fulfill({ headers: corsHeaders, json: answer }));
  const keyPath = '/user/device/key';
  await startPushLogin(page);
  const registered = page.waitForResponse((r) => new URL(r.url()).pathname === keyPath && r.status() === 201);
  await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
  await registered;
  await expectSignedIn(page, answer);
  return answer;
}

/** The push subscription the stubbed browser returns. */
export const sub = { endpoint: 'https://push.example.test/subscriptions/42', keys: { p256dh: 'p256dh-key', auth: 'auth-key' } };
export type BrowserState = 'supported' | 'no-push' | 'blocked' | 'deny-permission' | 'existing' | 'subscribe-fails';
export type BrowserCalls = {
  permission: number;
  unsubscribed: number;
  registered: string[];
  /** The scope each registration asked for; undefined for the browser's default. */
  scopes: (string | undefined)[];
  subscriptions: { userVisibleOnly: boolean; key: number[] }[];
};
/** The browser's push support, stubbed in `state`; `window.pushBrowserCalls` records what the page asked it for. */
export async function stubBrowser(page: Page, state: BrowserState) {
  await page.addInitScript(
    ({ state, sub }) => {
      const calls: BrowserCalls = { permission: 0, unsubscribed: 0, registered: [], scopes: [], subscriptions: [] };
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
          register: async (url: string, options?: { scope?: string }) => {
            calls.registered.push(url);
            calls.scopes.push(options?.scope);
            return registration;
          },
        },
      });
    },
    { state, sub },
  );
}
