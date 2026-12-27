import 'fake-indexeddb/auto';
import { createHash, webcrypto } from 'node:crypto';
import type { Passflow } from '@passflow/core';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import axios, { AxiosHeaders } from 'axios';
import { IDBFactory } from 'fake-indexeddb';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePassflow } from '@/hooks/use-passflow';
import appSettings from '../../../../playwright/tests/responses/app-settings-default.json';
import { PassflowProvider } from '../passflow-provider';

const jwt = (type: string) =>
  [
    'eyJhbGciOiJub25lIn0',
    Buffer.from(
      JSON.stringify({
        type,
        sub: 'device-user',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString('base64url'),
    'signature',
  ].join('.');
type Seen = { path: string; proof?: string; credentials?: boolean };
const adapter = axios.defaults.adapter;

describe('device key configuration on the mounted provider', () => {
  let seen: Seen[];
  let loginRefreshToken: string;
  beforeEach(() => {
    loginRefreshToken = jwt('refresh');
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('crypto', webcrypto);
    seen = [];
    axios.defaults.adapter = async (config) => {
      const path = new URL(config.url ?? '/', config.baseURL ?? 'https://auth.example.test').pathname;
      const header = AxiosHeaders.from(config.headers).get('X-Passflow-Device-Proof');
      seen.push({ path, proof: typeof header === 'string' ? header : undefined, credentials: config.withCredentials });
      const answers: Record<string, unknown> = {
        '/app/settings': { ...appSettings, pkce_enabled: false },
        '/settings': {},
        '/settings/password': {},
        '/auth/device/challenge': { challenge: 'dc-1' },
        '/user/device/key': {},
        '/auth/login': { access_token: jwt('access'), refresh_token: loginRefreshToken, refresh_challenge: 'rc-1' },
        '/auth/refresh': { access_token: jwt('access'), refresh_token: jwt('refresh'), refresh_challenge: 'rc-2' },
      };
      if (!(path in answers)) throw Error('Unconfigured request: ' + path);
      return { data: answers[path], status: path === '/user/device/key' ? 201 : 200, statusText: 'OK', headers: {}, config };
    };
  });
  afterEach(() => {
    cleanup();
    axios.defaults.adapter = adapter;
    localStorage.clear();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });
  async function mount(initial?: boolean) {
    let deviceKey = initial;
    const wrapper = ({ children }: PropsWithChildren) => (
      <PassflowProvider appId='app' url='https://auth.example.test' deviceKey={deviceKey} signInRequired={false}>
        {children}
      </PassflowProvider>
    );
    const hook = renderHook((): Passflow => usePassflow(), { wrapper });
    await waitFor(() => expect(hook.result.current).toBeTruthy());

    return {
      result: hook.result,
      toggle: () => {
        deviceKey = !deviceKey;
        hook.rerender();
      },
    };
  }
  const credentials: Parameters<Passflow['signIn']>[0] = { email: 'person@example.test', password: 'Example123!' };
  const claims = (proof?: string) => {
    expect(proof?.split('.')).toHaveLength(3);
    return JSON.parse(Buffer.from(proof!.split('.')[1], 'base64url').toString('utf8'));
  };
  it.each([false, true])('binds sign-in and refresh after enrolment (rerender=%s)', async (rerender) => {
    const host = await mount(true);
    const pf = host.result.current;
    if (rerender) {
      host.toggle();
      expect(host.result.current).toBe(pf);
    }
    const login = () => pf.signIn(credentials);
    await act(async () => {
      await login();
      await pf.enrolDeviceKey();
      await login();
      await pf.refreshToken();
    });
    const logins = seen.filter((r) => r.path === '/auth/login');
    expect(logins).toHaveLength(2);
    expect(logins[0].proof).toBeUndefined();
    expect(claims(logins[1].proof)).toMatchObject({ use: 'sign_in', jti: 'dc-1', did: pf.getDeviceId() });
    const refresh = seen.find((r) => r.path === '/auth/refresh');
    expect(refresh?.credentials).toBe(true);
    const jti = createHash('sha256').update(loginRefreshToken).digest('base64url');
    expect(claims(refresh?.proof)).toMatchObject({ use: 'refresh', jti, did: pf.getDeviceId() });
  });
  it.each([false, undefined])('does not enrol or send proofs with deviceKey=%s', async (setting) => {
    const { result } = await mount(setting);
    await act(async () => {
      await result.current.signIn(credentials);
      await expect(result.current.enrolDeviceKey()).rejects.toThrow(/device keys are off/i);
      await result.current.signIn(credentials);
      await result.current.refreshToken();
    });
    expect(seen.map((r) => r.path)).toEqual(expect.arrayContaining(['/auth/login', '/auth/refresh']));
    expect(seen.some((r) => r.proof || ['/auth/device/challenge', '/user/device/key'].includes(r.path))).toBe(false);
  });
});
