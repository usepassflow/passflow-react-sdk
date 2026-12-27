import { webcrypto } from 'node:crypto';
import { type Passflow, PassflowEvent, PassflowProvider, useAppSettings, useAuth, usePassflow } from '@passflow/react';
import { act, cleanup, waitFor } from '@testing-library/react';
import axios, { AxiosError } from 'axios';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { type ComponentProps, type PropsWithChildren, useLayoutEffect } from 'react';
import { afterEach, expect, vi } from 'vitest';
import { APP_ID, installLocation, jwt, sessionTokens } from './handoff-harness';
import { appSettingsFixture, passflowSettingsFixture, providerConfig, stubBrowserApis } from './passflow-fixtures';

export const api = providerConfig.url;
export const credentials = { email: 'reader@example.test', password: 'Str0ngPassword!724' };
export const setupText = 'This service is not set up correctly. Contact its administrator.';
export const originId = 'error.api.origin.not.allowed';
export const tenant = { id: 'notes', name: 'Notes', roles: ['editor'], groups: [] };

export function claims(acr = '2') {
  const iat = Math.floor(Date.now() / 1000);
  return {
    aud: [APP_ID],
    iss: `${api}/`,
    iat,
    exp: iat + 3600,
    auth_time: iat,
    sub: 'reader',
    sid: 'session-a',
    acr,
    email: credentials.email,
    phone_number: '+12025550123',
    tenants: [tenant],
  };
}

export const cookie = (acr = '2') => ({
  token_delivery: 'cookie' as const,
  cookies: ['access', 'refresh'],
  expires_in: 3600,
  id_token: jwt(claims(acr)),
});

export const json = () => ({
  ...sessionTokens(),
  token_delivery: 'json_body' as const,
  expires_in: 3600,
  token_type: 'Bearer',
  access_token: jwt({ ...claims('1'), type: 'access', jti: 'access-a', scope: 'openid email offline' }),
  refresh_token: jwt({ ...claims(), type: 'refresh', jti: 'refresh-a' }),
  id_token: jwt(claims('3')),
});

export type Reply = { status?: number; data?: unknown; headers?: Record<string, string> };
export const refused = (status: number, id = 'error.server', message = 'Private diagnostic') => ({
  status,
  data: { error: { status, id, message, time: new Date().toISOString(), location: '' } },
});
export const noContent = { status: 204 };
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

export type Call = {
  origin: string;
  path: string;
  method: string;
  headers: Headers;
  credentials: boolean;
  body: unknown;
};
type Answer = Reply | Promise<Reply> | ((request: Call) => Reply | Promise<Reply>);

function parse(raw: unknown) {
  if (typeof raw !== 'string' || !raw) return raw || undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return Object.fromEntries(new URLSearchParams(raw));
  }
}

const adapter = axios.defaults.adapter;
const clients = new Set<Passflow>();
let previousUrl: string;
export function closeClient(core: Passflow) {
  clients.delete(core);
  core.twoFactor.clearPartialAuthState();
  core.dispose();
}

afterEach(() => {
  cleanup();
  for (const core of clients) closeClient(core);
  axios.defaults.adapter = adapter;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  if (previousUrl) history.replaceState(null, '', previousUrl);
});

type Options = {
  path?: string;
  recordLocation?: boolean;
  settings?: Record<string, unknown>;
  provider?: Partial<ComponentProps<typeof PassflowProvider>>;
};

export function page(options: Options = {}) {
  previousUrl = location.href;
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', options.path ?? '/web/signin');
  stubBrowserApis();
  vi.stubGlobal('crypto', webcrypto);
  const address = window.location;
  const navigations: string[] = options.recordLocation === false ? [] : installLocation(address.href).navigations;
  if (options.provider?.parseQueryParams && options.recordLocation !== false) {
    // Core cleans a code landing with history.replaceState. Keep reads live while
    // retaining the handoff harness's setters for full-page navigations.
    for (const key of ['href', 'pathname', 'search', 'hash'] as const) {
      Object.defineProperty(window.location, key, { get: () => address[key] });
    }
  }
  const routes = new Map<string, Answer>();
  const requests: Call[] = [];
  const calls = (path: string) => requests.filter((r) => r.path === path);
  const settings = { ...appSettingsFixture, token_delivery: 'cookie', ...options.settings };
  routes.set('/settings', { data: passflowSettingsFixture });
  // Core reads the password policy from its own address.
  routes.set('/settings/password', { data: passflowSettingsFixture });
  routes.set('/app/settings', { data: settings });
  routes.set('/user/me', { data: { id: 'reader', email: credentials.email } });
  routes.set('/auth/login', { data: cookie() });

  async function send(url: URL, method: string, headers: Headers, credentials: boolean, raw: unknown): Promise<Reply> {
    const request = {
      origin: url.origin,
      path: url.pathname,
      method: method.toUpperCase(),
      headers,
      credentials,
      body: parse(raw),
    };
    requests.push(request);
    const reply = routes.get(request.path) ?? refused(404, 'test.unhandled');
    return typeof reply === 'function' ? reply(request) : reply;
  }

  // The unit config aliases axios to the copy used by core. Unlike a real adapter,
  // a custom adapter must reject HTTP error statuses itself.
  axios.defaults.adapter = async (config) => {
    const url = new URL(axios.getUri(config), location.href);
    const headers = new Headers();
    for (const [key, value] of Object.entries(config.headers.toJSON())) headers.set(key, String(value));
    let reply: Reply;
    try {
      reply = await send(url, config.method ?? 'GET', headers, !!config.withCredentials, config.data);
    } catch {
      throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    }
    const status = reply.status ?? 200;
    const response = { config, status, statusText: String(status), data: reply.data, headers: reply.headers ?? {} };
    if (config.validateStatus && !config.validateStatus(status)) {
      throw new AxiosError(
        `Request failed with status code ${status}`,
        status >= 500 ? 'ERR_BAD_RESPONSE' : 'ERR_BAD_REQUEST',
        config,
        {},
        response,
      );
    }
    return response;
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(typeof input === 'string' ? new URL(input, location.href) : input, init);
    const reply = await send(
      new URL(request.url),
      request.method,
      request.headers,
      request.credentials === 'include',
      await request.text(),
    );
    const headers = new Headers(reply.headers);
    headers.set('Content-Type', 'application/json');
    return new Response(JSON.stringify(reply.data) ?? null, { status: reply.status ?? 200, headers });
  });

  return {
    routes,
    calls,
    requests,
    settings,
    navigations,
    Provider: ({ children }: PropsWithChildren) => (
      <PassflowProvider
        {...providerConfig}
        navigate={({ to }) => {
          navigations.push(to);
        }}
        {...options.provider}
      >
        {children}
      </PassflowProvider>
    ),
  };
}

export function usePage() {
  const core = usePassflow();
  const auth = useAuth();
  const { appSettings } = useAppSettings();
  useLayoutEffect(() => {
    clients.add(core);
  }, [core]);
  return { core, auth, appSettings };
}

type Mounted = { current: ReturnType<typeof usePage> };

export async function ready(result: Mounted) {
  await waitFor(() => expect(result.current.appSettings).toBeTruthy());
  return result.current.core;
}

export async function signIn(result: Mounted) {
  const core = await ready(result);
  await act(async () => {
    await core.signIn(credentials);
  });
  await waitFor(() => expect(result.current.auth.isSignedIn).toBe(true));
  return core;
}

export function observe(core: Passflow) {
  const events: PassflowEvent[] = [];
  const errors: unknown[] = [];
  const subscriber = {
    onAuthChange(event: PassflowEvent, payload?: unknown) {
      events.push(event);
      if (event === PassflowEvent.Error) errors.push(payload);
    },
  };
  core.subscribe(subscriber);
  return { events, errors, stop: () => core.unsubscribe(subscriber) };
}

/** Another user signs in in another tab: their ID token takes the place of this one's in the shared storage. */
export async function endSession(core: Passflow) {
  const { events, stop } = observe(core);
  const key = Object.keys(localStorage).find((name) => name.includes('id_token'))!;
  const oldValue = localStorage.getItem(key);
  const newValue = jwt({ ...claims(), sub: 'other', sid: 'session-b' });
  await act(async () => {
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }));
  });
  stop();
  expect(events).toEqual([PassflowEvent.SessionExpired]);
  expect(localStorage.getItem(key)).toBe(newValue);
}

/** A browser that can enrol a device key and hold a push subscription. The permission prompt waits for `allow`. */
export function stubPushBrowser() {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  vi.stubGlobal('isSecureContext', true);
  const permission = deferred<NotificationPermission>();
  const notification = { permission: 'default', requestPermission: vi.fn(() => permission.promise) };
  vi.stubGlobal('Notification', notification);
  vi.stubGlobal('PushManager', class {});
  const data = { endpoint: 'https://push.example/device', keys: { auth: 'auth', p256dh: 'key' } };
  let held: object | null = null;
  const subscribe = vi.fn(async () => {
    held = { ...data, toJSON: () => data, unsubscribe: async () => true };
    return held;
  });
  const registration = {
    active: { state: 'activated' },
    pushManager: { getSubscription: async () => held, subscribe },
  };
  const nav = Object.create(navigator);
  Object.defineProperty(nav, 'serviceWorker', {
    value: {
      getRegistration: async () => registration,
      register: async () => registration,
      ready: Promise.resolve(registration),
    },
  });
  vi.stubGlobal('navigator', nav);
  return {
    asked: notification.requestPermission,
    subscribe,
    allow() {
      notification.permission = 'granted';
      permission.resolve('granted');
    },
  };
}

export function expectSessionRequest(request: Call) {
  expect(request).toMatchObject({ origin: api, credentials: true });
  expect(request.headers.get('X-Passflow-CSRF')).toBe('1');
  expect(request.headers.has('Authorization')).toBe(false);
}
