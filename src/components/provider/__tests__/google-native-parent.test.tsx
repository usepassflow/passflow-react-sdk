import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGoogleNative, usePassflow } from '@/hooks';
import { followParentAnswer } from '../passflow-provider';
import {
  appId,
  installLandingEnvironment,
  makeObserved,
  type Network,
  renderLanding,
  sendAxiosThroughXhr,
} from './support/federated-harness';
import { googleSettings, installPicker, nativeComplete, nativeStart } from './support/native-picker';

const origin = 'https://auth.example.com';
const parent = 'parent-1';
const callback = 'https://rp.example.test/callback';
const destination = `${callback}?code=one&state=s`;
const key = `passflow_last_sign_in_method_${appId}`;
let network: Network;
let picker: ReturnType<typeof installPicker>;
afterEach(() => {
  picker?.restore();
  network?.restore();
  for (const f of document.querySelectorAll('form')) f.remove();
});
async function mount(hold = false, flow = false) {
  network = installLandingEnvironment({ pathname: '/web/signin', search: `?appid=${appId}&parent_challenge_id=${parent}` });
  const fetchUrls: URL[] = [];
  const transport = window.fetch.bind(window);
  vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' || input instanceof URL ? input : input.url;
    fetchUrls.push(new URL(url, window.location.origin));
    return transport(input, init);
  });
  sendAxiosThroughXhr();
  picker = installPicker(network, hold);
  network.endpoints.set(`/oidc/requests/${parent}`, { data: { request_id: parent, redirect_uri: callback, state: 's' } });
  network.endpoints.set('/auth/session/exchange', { status: 401, data: { error: 'login_required' } });
  let hook!: ReturnType<typeof useGoogleNative>;
  let core!: ReturnType<typeof usePassflow>;
  function Probe() {
    hook = useGoogleNative();
    core = usePassflow();
    return null;
  }
  const observed = makeObserved();
  renderLanding({ observed, flow, children: <Probe /> });
  await network.releaseSettings(googleSettings(network));
  await waitFor(() => expect(hook.autoAvailable).toBe(true));
  return {
    get hook() {
      return hook;
    },
    get core() {
      return core;
    },
    observed,
    fetchUrls,
  };
}
const records = (path: string) => network.requests.filter((r) => r.path === path);
const post = (transport: 'fetch' | 'xhr', url: string) =>
  transport === 'xhr'
    ? axios.post(url, { sample: true })
    : fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sample: true }),
      });

describe('REQ-6 REQ-8 parent ownership at the transport boundary', () => {
  it.each(['redirect', 'form_post'] as const)(
    'native complete injects the parent; records before following %s exactly once',
    async (kind) => {
      const h = await mount(false, true);
      const atNavigation: Array<string | null> = [];
      const assign = window.location.assign.bind(window.location);
      vi.spyOn(window.location, 'assign').mockImplementation((url) => {
        atNavigation.push(localStorage.getItem(key));
        assign(url);
      });
      const posts: string[] = [];
      vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
        posts.push(this.action);
        atNavigation.push(localStorage.getItem(key));
      });
      const answer = {
        sign_in_method: 'google',
        ...(kind === 'redirect'
          ? { redirect_url: destination }
          : { form_post: { action: callback, fields: { code: 'one', state: 's' } } }),
      };
      network.endpoints.set(nativeComplete, { data: answer });
      const button = await screen.findByRole('button', { name: /^google$/i });
      await act(async () => {
        fireEvent.click(button);
      });
      await waitFor(() => expect(atNavigation).toEqual(['google']));
      expect(picker.calls).toEqual(['active']);
      expect(records(nativeStart)).toHaveLength(1);
      expect(records(nativeComplete).map((r) => r.body)).toEqual([
        expect.objectContaining({ challenge_id: 'native-1', parent_challenge_id: parent }),
      ]);
      expect(atNavigation).toEqual(['google']);
      expect(network.forwards).toEqual(kind === 'redirect' ? [destination] : []);
      expect(posts).toEqual(kind === 'form_post' ? [callback] : []);
      expect(h.observed.navigations).toEqual([]);
      // The completion can reach both the interceptor and an explicit caller.
      localStorage.setItem(key, 'other');
      followParentAnswer(answer, appId);
      expect(localStorage.getItem(key)).toBe('other');
      expect(atNavigation).toHaveLength(1);
    },
  );
  it('before a token the password action can claim the parent without a native complete', async () => {
    const h = await mount(true);
    localStorage.setItem(key, 'google');
    const attempt = h.hook.autoSignIn(new AbortController().signal);
    await waitFor(() => expect(picker.calls).toEqual(['passive']));
    act(() => h.hook.cancelAuto());
    expect(await attempt).toEqual({ status: 'none' });
    network.endpoints.set('/auth/login', { data: { redirect_url: destination, sign_in_method: 'other' } });
    await act(async () => {
      await h.core.signIn({ email: 'user@example.test', password: 'fixture-password' });
    });
    expect(records(nativeComplete)).toEqual([]);
    expect(records('/auth/login').map((r) => r.body.parent_challenge_id)).toEqual([parent]);
    expect(network.forwards).toEqual([destination]);
    expect(localStorage.getItem(key)).toBe('other');
  });
  for (const transport of ['xhr', 'fetch'] as const) {
    it.each(['/auth/login', nativeStart, nativeComplete])(
      `${transport} matches the Passflow origin as well as the path: %s`,
      async (path) => {
        await mount();
        network.endpoints.set(path, { data: { redirect_url: destination, sign_in_method: 'google' } });
        await act(async () => {
          await post(transport, `https://widget.example.test${path}`);
        });
        expect(records(path).map((r) => r.body)).toEqual([{ sample: true }]);
        expect(network.forwards).toEqual([]);
        expect(localStorage.getItem(key)).toBeNull();
        network.endpoints.set(path, { data: { redirect_url: `${callback}?code=local&state=s`, sign_in_method: 'other' } });
        await act(async () => {
          await post(transport, origin + path);
        });
        expect(records(path).map((r) => r.body)).toEqual([{ sample: true }, { sample: true, parent_challenge_id: parent }]);
        await waitFor(() => expect(network.forwards).toEqual([`${callback}?code=local&state=s`]));
        expect(localStorage.getItem(key)).toBe('other');
      },
    );
  }
  it.each([false, true])('real passwordless completion with continuation only, sign_in_method present=%s', async (tagged) => {
    const h = await mount();
    localStorage.setItem(key, 'google');
    const path = '/auth/passwordless/complete';
    network.endpoints.set(path, { data: { redirect_url: destination, ...(tagged ? { sign_in_method: 'other' } : {}) } });
    await act(async () => {
      await h.core.passwordlessSignInComplete({ challenge_id: 'email-code', otp: '123456' });
    });
    expect(network.forwards).toEqual([destination]);
    expect(localStorage.getItem(key)).toBe(tagged ? 'other' : 'google');
  });
  it.each([
    ['query refusal', { redirect_url: `${callback}?error=access_denied&state=s` }],
    ['form refusal', { form_post: { action: callback, fields: { error: 'access_denied', state: 's' } } }],
    ['step-up continuation', { redirect_url: destination }],
    ['unsafe destination', { redirect_url: 'file:///not-a-callback', sign_in_method: 'other' }],
  ] as const)('%s does not record a completed method', async (_, answer) => {
    await mount();
    localStorage.setItem(key, 'google');
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
    network.endpoints.set('/auth/login', { data: answer });
    await act(async () => {
      await post('xhr', origin + '/auth/login');
    });
    expect(localStorage.getItem(key)).toBe('google');
  });
  it('a session exchange without a method leaves earlier sign-in history intact', async () => {
    const { fetchUrls } = await mount();
    expect(fetchUrls.filter((url) => url.pathname === '/auth/session/exchange').map((url) => url.origin)).toEqual([origin]);
    localStorage.setItem(key, 'google');
    network.endpoints.set('/auth/session/exchange', { data: { redirect_url: destination } });
    await act(async () => {
      await post('fetch', origin + '/auth/session/exchange');
    });
    await waitFor(() => expect(network.forwards).toEqual([destination]));
    expect(localStorage.getItem(key)).toBe('google');
  });
  it('explicitly following an answer not seen by the interceptor records before navigation', async () => {
    network = installLandingEnvironment({ search: '' });
    vi.resetModules();
    const { followParentAnswer: follow, hasFollowedOIDCRedirect } = await import('../passflow-provider');
    expect(hasFollowedOIDCRedirect()).toBe(false);
    expect(localStorage.getItem(key)).toBeNull();

    const departures: Array<{ url: string; method: string | null }> = [];
    vi.spyOn(network.forwards, 'push').mockImplementation((url) => departures.push({ url, method: localStorage.getItem(key) }));
    expect(follow({ redirect_url: destination, sign_in_method: 'google' }, appId)).toBe('followed');
    await waitFor(() => expect(departures).toEqual([{ url: destination, method: 'google' }]));
  });
});
