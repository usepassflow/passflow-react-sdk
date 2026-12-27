import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import axios from 'axios';
import { IDBFactory } from 'fake-indexeddb';
import type { ComponentProps, PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { useUpgrade } from '@/hooks/use-upgrade';
import appSettings from '../../../../playwright/tests/responses/app-settings-default.json';

type Upgrade = ComponentProps<typeof PassflowProvider>['upgrade'];
const adapter = axios.defaults.adapter;

const mount = async (upgrade?: Upgrade) => {
  const { result, unmount } = renderHook(() => useUpgrade(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <PassflowProvider url='https://auth.example.test' appId='app' upgrade={upgrade} signInRequired={false}>
        {children}
      </PassflowProvider>
    ),
  });
  await waitFor(() => expect(result.current.enabled).toBe(true));
  unmount();
};

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('crypto', webcrypto);
  axios.defaults.adapter = async (config) => ({
    data: new URL(config.url ?? '/', config.baseURL).pathname === '/app/settings' ? appSettings : {},
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  });
});

afterEach(() => {
  cleanup();
  axios.defaults.adapter = adapter;
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('warns once when upgrade is a boolean, and never for an options object or no prop', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const deprecations = () => warn.mock.calls.filter(([text]) => String(text).includes('deprecated and ignored'));

  await mount();
  await mount({ interceptFetch: false });
  expect(deprecations()).toHaveLength(0);

  await mount(false);
  await mount(true);
  expect(deprecations()).toHaveLength(1);
});
