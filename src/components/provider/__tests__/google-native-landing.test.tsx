import { Providers } from '@passflow/core';
import { act, waitFor } from '@testing-library/react';
import { useContext } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { PassflowContext, type PassflowContextType } from '@/context';
import { useGoogleNative } from '@/hooks';
import {
  appId,
  authTokens,
  factorAnswer,
  installLandingEnvironment,
  makeObserved,
  type Network,
  renderLanding,
  sendAxiosThroughXhr,
  writeSlot,
} from './support/federated-harness';
import { googleSettings, installPicker, nativeStart } from './support/native-picker';

let network: Network;
let picker: ReturnType<typeof installPicker>;
const key = (id: string) => `passflow_last_sign_in_method_${id}`;
let context: PassflowContextType | undefined;
let native: ReturnType<typeof useGoogleNative>;
function Probe() {
  context = useContext(PassflowContext);
  native = useGoogleNative();
  return null;
}
// Create the returning tab's session storage through the public redirect flow. Keep the
// values opaque: it is the SDK, not this fixture, that knows where the provider belongs.
async function departingTab(provider: 'google' | 'facebook') {
  const tab = installLandingEnvironment({ search: '' });
  try {
    const observed = makeObserved();
    renderLanding({ observed, flow: false });
    await tab.releaseSettings();
    await waitFor(() => expect(observed.settingsReady).toBe(true));
    await act(async () => {
      observed.current!.federatedAuthWithRedirect({
        provider: Providers[provider],
        redirect_url: window.location.href,
        scopes: ['openid', 'email'],
      });
    });
    await waitFor(() => expect(tab.forwards).toHaveLength(1));
    return Array.from({ length: sessionStorage.length }, (_, i) => {
      const key = sessionStorage.key(i)!;
      return [key, sessionStorage.getItem(key)!] as const;
    });
  } finally {
    tab.restore();
  }
}
async function mount({
  provider,
  secondFactor = false,
  returning = false,
}: {
  provider?: 'google' | 'facebook';
  secondFactor?: boolean;
  returning?: boolean;
} = {}) {
  const saved = provider ? await departingTab(provider) : undefined;
  network = installLandingEnvironment(
    secondFactor ? { pathname: '/web/signin', search: `#tfa_token=${factorAnswer().tfa_token}` } : { pathname: '/web/signin' },
  );
  sendAxiosThroughXhr();
  picker = installPicker(network);
  if (!secondFactor) {
    if (saved) {
      for (const [k, v] of saved) sessionStorage.setItem(k, v);
    } else writeSlot();
  }
  if (returning) localStorage.setItem(key(appId), 'google');
  const observed = makeObserved();
  if (secondFactor) {
    renderLanding({
      observed,
      flow: false,
      children: (
        <>
          <PassflowFlow pathPrefix='/web' federatedLanding='app' />
          <Probe />
        </>
      ),
    });
  } else {
    renderLanding({ observed, mode: 'app', factorPath: '/web/two-factor-verify', children: <Probe /> });
  }
  return observed;
}
afterEach(() => {
  picker?.restore();
  network?.restore();
});
const exchanging = () =>
  waitFor(() => expect(network.requests.filter((r) => r.path === '/auth/pkce_exchange')).toHaveLength(1));
const noPicker = () => {
  expect(picker.calls).toEqual([]);
  expect(network.requests.filter((r) => r.path === nativeStart)).toEqual([]);
};

describe('REQ-4 REQ-6 a landing owns its page and its app', () => {
  it('code landing stays ineligible before and after the held exchange, despite Google history and settings', async () => {
    const h = await mount({ provider: 'google', returning: true });
    await exchanging();
    await network.releaseSettings(googleSettings(network));
    await waitFor(() => expect(native.available).toBe(true));
    expect(native.autoAvailable).toBe(false);
    noPicker();
    await network.releaseExchange();
    await waitFor(() => expect(h.outcome).toBe('signed-in'));
    expect(new URLSearchParams(window.location.search).has('code')).toBe(false);
    expect(native.autoAvailable).toBe(false);
    noPicker();
  });
  it('TFA landing that core cleaned still offers no passive picker and routes to verification', async () => {
    const h = await mount({ secondFactor: true, returning: true });
    await network.releaseSettings({ ...googleSettings(network), pkce_enabled: false });
    await waitFor(() => expect(window.location.pathname).toBe('/web/two-factor-verify'));
    expect(window.location.hash).toBe('');
    expect(h.current!.isTwoFactorVerificationRequired()).toBe(true);
    await waitFor(() => expect(native.available).toBe(true));
    expect(native.autoAvailable).toBe(false);
    noPicker();
  });
  it.each(['settings-first', 'exchange-first'])(
    '%s: provider on a Google landing survives an instance replacement',
    async (order) => {
      const h = await mount({ provider: 'google' });
      await exchanging();
      const first = h.current;
      const releaseSettings = async () => {
        await network.releaseSettings({
          ...googleSettings(network),
          defaults: { scopes: ['openid', 'email', 'profile', 'custom.read'] },
        });
        await waitFor(() => expect(context!.state.scopes).toContain('custom.read'));
      };
      if (order === 'settings-first') {
        await releaseSettings();
        expect(h.current).toBe(first);
      }
      await network.releaseExchange(authTokens());
      await waitFor(() => expect(localStorage.getItem(key(appId))).toBe('google'));
      if (order === 'exchange-first') await releaseSettings();
      await waitFor(() => expect(h.current).not.toBe(first));
      expect(localStorage.getItem(key(appId))).toBe('google');
    },
  );
  it.each([
    ['facebook', 'other'],
    [undefined, null],
  ] as const)('landing provider %s records %s', async (provider, value) => {
    const h = await mount({ provider });
    await exchanging();
    await network.releaseSettings(googleSettings(network));
    await network.releaseExchange();
    await waitFor(() => expect(h.outcome).toBe('signed-in'));
    expect(localStorage.getItem(key(appId))).toBe(value);
  });
  it('an app switch during exchange cannot record the old landing under the new app', async () => {
    const h = await mount({ provider: 'google' });
    await exchanging();
    await network.releaseSettings(googleSettings(network));
    const first = h.current;
    network.endpoints.set('/app/settings', { data: { ...googleSettings(network), id: 'next-app' } });
    act(() => context!.dispatch({ type: 'SET_PASSFLOW_STATE', payload: { appId: 'next-app' } }));
    expect(h.current).toBe(first);
    await network.releaseExchange();
    await waitFor(() => expect(h.current).not.toBe(first));
    await waitFor(() => expect(localStorage.getItem(key(appId))).toBe('google'));
    expect(localStorage.getItem(key('next-app'))).toBeNull();
  });
});
