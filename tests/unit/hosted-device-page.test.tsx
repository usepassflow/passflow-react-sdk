import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { appId } from '@/components/provider/__tests__/support/federated-harness';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useAuth } from '@/hooks/use-auth';
import { type DeviceVerifyInfo, useDeviceVerify } from '@/hooks/use-device-verify';
import { calls, credentials, failure, infoPath, openPage, provider, settings } from './support/hosted-page';

const exchange = '/auth/session/exchange';
const code = 'WDJB-MJHT';
const search = '?user_code=' + code;

describe('Opening the device page', () => {
  for (const path of ['/oidc/device/', '/x/oidc/device', '/x/oidc/device/', '/gateway/v2/oidc/device///']) {
    it.each([false, true])(`${path} reads no account and exchanges no session, parent: %s`, async (parent) => {
      const net = openPage(path, search + '&appid=' + appId + (parent ? '&parent_challenge_id=p' : ''));
      net.endpoints.set('/oidc/requests/p', { data: { request_id: 'p', redirect_uri: 'https://rp.example/cb' } });
      net.endpoints.set(exchange, { data: { redirect_url: 'https://rp.example/cb?code=answer' } });
      const { result } = renderHook(() => ({ app: useAppSettings().appSettings, auth: useAuth() }), {
        wrapper: provider(),
      });
      await net.releaseSettings(settings(net));
      await waitFor(() => expect(result.current.app).toBeTruthy());
      expect(result.current.auth.isSessionLoading).toBe(false);
      expect(calls(net, infoPath)).toEqual([]);
      expect(calls(net, exchange)).toEqual([]);
      expect(net.forwards).toEqual([]);
    });
  }
});

it.each(['/oidc/devices', '/oidc/device/info'])('%s is not the device page and still reads the account', async (path) => {
  const net = openPage(path, search);
  const { result } = renderHook(useAuth, { wrapper: provider() });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current.isSignedIn).toBe(true));
  expect(calls(net, infoPath)).toHaveLength(1);
});

const canonical = '/oidc/device';
const routes = [
  ['/x/oidc/device', '/x/oidc/device'],
  ['/org/gateway/oidc/device///', '/org/gateway/oidc/device'],
  ['/web/device', canonical],
  ['/', canonical],
  ['//gateway.example/oidc/device', canonical],
];

async function device(path: string, base: string) {
  // Keep a leading double slash in the pathname rather than changing the host.
  const net = openPage(path.startsWith('//') ? location.origin + path : path, search);
  expect(location.pathname).toBe(path);
  const info: DeviceVerifyInfo = {
    mode: 'full_login',
    user_code: code,
    app_name: 'Notes',
    csrf_token: 'csrf',
    methods: { password: true, passkey: true },
    scopes: ['openid'],
    claims: [],
    scope_metadata: [{ scope: 'openid', label: 'Sign in', description: '', required: true }],
  };
  net.endpoints.set(base + '/info', { data: info });
  net.endpoints.set(base + '/authenticate', {
    data: {
      email: credentials.email,
      approval_ticket: 'first',
      device_mode: info.mode,
      second_factor_required: true,
      second_factor_methods: ['totp'],
      totp_digits: 6,
    },
  });
  net.endpoints.set(base + '/second-factor', {
    data: { approval_ticket: 'both', required_scopes: ['openid'], claims: [] },
  });
  net.endpoints.set(base + '/approve', { data: { approved: true } });
  // Stop at the server rather than asking jsdom to perform WebAuthn.
  net.endpoints.set(base + '/passkey/start', failure(400));
  vi.stubGlobal('PublicKeyCredential', class {});
  const nav = Object.create(navigator);
  Object.defineProperty(nav, 'credentials', { value: { get: async () => null } });
  vi.stubGlobal('navigator', nav);
  const original = fetch;
  const foreign: string[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.pathname.includes('/oidc/device/') && url.origin !== location.origin) {
      foreign.push(url.href);
      return Promise.resolve(Response.error());
    }
    return original(input, init);
  });
  const { result } = renderHook(useDeviceVerify, { wrapper: provider() });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  const traffic = () => net.requests.filter((r) => r.path.includes('/oidc/device/')).map((r) => r.path);
  return { net, result, traffic, foreign };
}

describe('Requests of the device page', () => {
  it.each(routes)('at %s sign-in, second factor and approval go under %s', async (path, base) => {
    const { result, traffic, foreign, net } = await device(path, base);
    await act(() => result.current.signInWithPassword(credentials.email, credentials.password));
    expect(result.current.status).toBe('second_factor');
    await act(() => result.current.submitSecondFactor('totp', '123456'));
    expect(result.current.status).toBe('signed_in');
    await act(() => result.current.approve());
    expect(result.current.status).toBe('done');
    expect(traffic()).toEqual(['/info', '/authenticate', '/second-factor', '/approve'].map((part) => base + part));
    expect(calls(net, base + '/approve')[0]?.body.approval_ticket).toBe('both');
    expect(foreign).toEqual([]);
  });

  it.each(routes)('at %s a passkey sign-in starts under %s', async (path, base) => {
    const { result, traffic, foreign } = await device(path, base);
    await act(() => result.current.signInWithPasskey());
    expect(traffic()).toEqual([base + '/info', base + '/passkey/start']);
    expect(foreign).toEqual([]);
  });
});
