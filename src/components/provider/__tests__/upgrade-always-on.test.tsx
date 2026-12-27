import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import axios from 'axios';
import { IDBFactory } from 'fake-indexeddb';
import type { ComponentProps, PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { useUpgrade } from '@/hooks/use-upgrade';
import appSettings from '../../../../playwright/tests/responses/app-settings-default.json';

type Settings = Partial<Pick<ComponentProps<typeof PassflowProvider>, 'upgrade' | 'backend' | 'tokenExchange'>>;
const adapter = axios.defaults.adapter;
const originalPath = () => window.location.pathname + window.location.search + window.location.hash;
let path: string;

const mount = (settings: Settings = {}) =>
  renderHook(() => useUpgrade(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <PassflowProvider url='https://auth.example.test' appId='app' {...settings} signInRequired={false}>
        {children}
      </PassflowProvider>
    ),
  });

beforeEach(() => {
  path = originalPath();
  window.history.replaceState(null, '', '/account');
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('crypto', webcrypto);
  axios.defaults.adapter = async (config) => {
    const path = new URL(config.url ?? '/', config.baseURL ?? 'https://auth.example.test').pathname;
    if (!['/app/settings', '/settings', '/settings/password'].includes(path)) {
      throw new Error('Unstubbed provider HTTP request: ' + path);
    }
    return {
      data: path === '/app/settings' ? { ...appSettings, pkce_enabled: false } : {},
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    };
  };
});

afterEach(() => {
  cleanup();
  axios.defaults.adapter = adapter;
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', path);
  vi.unstubAllGlobals();
});

describe('step-up on the mounted PassflowProvider', () => {
  it.each<[string, Settings]>([
    ['no upgrade prop', {}],
    ['upgrade=true', { upgrade: true }],
    ['upgrade=false', { upgrade: false }],
    ['upgrade options', { upgrade: { interceptFetch: false } }],
  ])('REQ-13 REQ-14 enables the hook with %s without implicitly patching fetch', async (_name, props) => {
    const fetchBefore = window.fetch;
    const { result } = mount(props);

    await waitFor(() => expect(result.current.enabled).toBe(true));
    expect(window.fetch).toBe(fetchBefore);
  });

  it('REQ-14 honors the explicit fetch interception option', async () => {
    const fetchBoundary = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchBoundary);
    const { result, unmount } = mount({ upgrade: { interceptFetch: true }, backend: 'https://api.example.test' });

    await waitFor(() => expect(result.current.enabled).toBe(true));
    await waitFor(() => expect(window.fetch).not.toBe(fetchBoundary));

    const interceptor = window.fetch;
    unmount();
    expect(window.fetch).not.toBe(interceptor);

    const url = 'https://api.example.test/resource';
    const response = await window.fetch(url);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it('REQ-15 enables the hook in token-exchange mode outside hosted login without a backend', async () => {
    // In token-exchange (BFF) mode the dialog is installed too: its step-up continues on the hosted sign-in.
    const { result } = mount({ tokenExchange: { enabled: true } });
    await act(async () => {});
    await waitFor(() => expect(result.current.enabled).toBe(true));
  });

  it('REQ-14 REQ-15 keeps the hook enabled in token-exchange mode with a backend', async () => {
    const { result } = mount({ tokenExchange: { enabled: true }, backend: 'https://api.example.test' });
    await waitFor(() => expect(result.current.enabled).toBe(true));
  });
});
