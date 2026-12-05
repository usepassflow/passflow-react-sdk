import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, jwt, setupEmailFlow, tokens } from './email-verification.helpers';
import settings from './responses/app-settings-google-native.json';

export const start = '/auth/federated/native/start/google';
export const complete = '/auth/federated/native/complete/google';
export const fallback = '/auth/federated/start/google';
export const key = 'passflow_last_sign_in_method_test_app_id';
type Behaviour = 'token' | 'network-error' | 'not-allowed' | 'hold';
type Call = { mode: string; mediation?: string; configURL: string; params: unknown };
type RequestOptions = CredentialRequestOptions & {
  identity?: { mode: string; providers: { configURL: string; params?: unknown }[] };
};
declare global {
  interface Window {
    __fedcm: { probed: boolean; calls: Call[]; behaviour: Behaviour; release?: () => void };
    __observePicker: (call: Call | 'aborted') => Promise<void>;
  }
}
export async function stubFedCM(page: Page, behaviour: Behaviour) {
  const calls: Call[] = [];
  const aborts: string[] = [];
  await page.exposeFunction('__observePicker', (event: Call | 'aborted') => {
    if (event === 'aborted') aborts.push(event);
    else calls.push(event);
  });
  await page.addInitScript(
    ({ behaviour, token }) => {
      const probe = { probed: false, calls: [] as Call[], behaviour } as Window['__fedcm'];
      window.__fedcm = probe;
      Object.defineProperty(window, 'IdentityCredential', { configurable: true, value: class {} });
      // The SDK offers the native picker from Chromium 132 on and reads the version
      // once, so that read marks the moment it has decided.
      Object.defineProperty(navigator, 'userAgentData', {
        configurable: true,
        value: {
          get brands() {
            probe.probed = true;
            return [{ brand: 'Chromium', version: '132' }];
          },
        },
      });
      const credentials = navigator.credentials;
      const original = credentials.get.bind(credentials);
      Object.defineProperty(credentials, 'get', {
        configurable: true,
        value: (options: RequestOptions = {}) => {
          if (!options.identity) return original(options);
          const { mode, providers } = options.identity;
          const provider = providers[0];
          if (!provider) return original(options);
          const { params, configURL } = provider;
          const abort = () => new DOMException('Cancelled', 'AbortError');
          if (options.signal?.aborted) {
            probe.probed = true;
            return Promise.reject(abort());
          }
          const call = { mode, mediation: options.mediation, configURL, params };
          probe.calls.push(call);
          void window.__observePicker(call);
          const answer = { token, isAutoSelected: false };
          switch (probe.behaviour) {
            case 'token':
              return Promise.resolve(answer);
            case 'network-error':
              return Promise.reject(new DOMException('Closed', 'NetworkError'));
            case 'not-allowed':
              return Promise.reject(new DOMException('Not allowed', 'NotAllowedError'));
            case 'hold':
              return new Promise((resolve, reject) => {
                const cancelled = () => {
                  void window.__observePicker('aborted');
                  reject(abort());
                };
                options.signal?.addEventListener('abort', cancelled, { once: true });
                probe.release = () => {
                  options.signal?.removeEventListener('abort', cancelled);
                  resolve(answer);
                };
              });
          }
        },
      });
    },
    { behaviour, token: jwt({ nonce: 'nonce-1' }) },
  );
  return { calls, aborts };
}
export async function setupNative(
  page: Page,
  options: {
    behaviour?: Behaviour;
    returning?: boolean;
    unsupported?: boolean;
    onlyGoogle?: boolean;
    facebook?: boolean;
    passwordMode?: boolean;
  } = {},
) {
  await setupEmailFlow(page);
  const paths: string[] = [];
  page.on('request', (request) => paths.push(new URL(request.url()).pathname));
  const strategies = options.onlyGoogle
    ? settings.auth_strategies.filter((s) => s.type === 'fim')
    : [...settings.auth_strategies];
  if (options.facebook) strategies.push({ type: 'fim', strategy: { fim_type: 'facebook' } });
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: {
        ...settings,
        ...(options.passwordMode ? { force_passwordless_login: false } : {}),
        auth_strategies: strategies,
      },
    }),
  );
  await page.route(`**${start}`, (route) =>
    route.fulfill({ json: { challenge_id: 'native-1', nonce: 'nonce-1', expires_in: 600 } }),
  );
  await page.route(`**${complete}`, (route) => route.fulfill({ json: tokens() }));
  await page.route('**/auth/federated/start/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Provider redirect</h1>' }),
  );
  const picker = options.unsupported ? { calls: [], aborts: [] } : await stubFedCM(page, options.behaviour ?? 'token');
  if (options.unsupported) {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'IdentityCredential');
    });
  }
  if (options.returning) {
    await page.addInitScript(
      ({ key, origin }) => {
        if (location.origin === origin && /\/(signin|signup)$/.test(location.pathname)) localStorage.setItem(key, 'google');
      },
      { key, origin: appOrigin },
    );
  }
  return { ...picker, count: (path: string) => paths.filter((p) => p === path).length };
}
export async function openForm(page: Page, path = '/web/signin', native = true) {
  const loaded = page.waitForResponse((r) => new URL(r.url()).pathname === '/app/settings' && r.ok());
  await page.goto(`${appOrigin}${path}`);
  await loaded;
  if (native) await waitForNativeReady(page);
  else {
    await expect(page.getByRole('button', { name: /^google$/i })).toBeVisible();
    await afterRender(page);
  }
}
export async function waitForNativeReady(page: Page) {
  await expect.poll(() => page.evaluate(() => window.__fedcm.probed)).toBe(true);
  await afterRender(page);
}
async function afterRender(page: Page) {
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}
