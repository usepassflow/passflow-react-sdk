import { PassflowEvent as E, Passflow, type PassflowEventPayload, type PassflowSubscriber } from '@passflow/core';
import { act, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appId,
  authTokens,
  factorAnswer,
  installLandingEnvironment,
  makeObserved,
  type Network,
  renderLanding,
  sendAxiosThroughXhr,
} from './support/federated-harness';

const key = `passflow_last_sign_in_method_${appId}`;
const remembered = () => localStorage.getItem(key);
const email = 'user@example.test';
let network: Network;
afterEach(() => {
  network?.restore();
  document.cookie = `passflow_last_method_${appId}=; Path=/; Max-Age=0`;
});

async function mount(cookie?: string) {
  network = installLandingEnvironment({ search: '' });
  sendAxiosThroughXhr();
  if (cookie) document.cookie = `passflow_last_method_${appId}=${cookie}; Path=/`;
  // Replay typed public core notifications to the same audience that receives them in the browser.
  const listeners = new Map<Passflow, Map<PassflowSubscriber, E[] | undefined>>();
  const subscribe = Passflow.prototype.subscribe,
    unsubscribe = Passflow.prototype.unsubscribe;
  vi.spyOn(Passflow.prototype, 'subscribe').mockImplementation(function (this: Passflow, sub, events) {
    const group = listeners.get(this) ?? new Map();
    group.set(sub, events);
    listeners.set(this, group);
    subscribe.call(this, sub, events);
  });
  vi.spyOn(Passflow.prototype, 'unsubscribe').mockImplementation(function (this: Passflow, sub, events) {
    const group = listeners.get(this);
    if (!events || !group?.get(sub)) group?.delete(sub);
    else
      group.set(
        sub,
        group.get(sub)!.filter((e) => !events.includes(e)),
      );
    unsubscribe.call(this, sub, events);
  });
  const observed = makeObserved();
  renderLanding({ observed, flow: false });
  await network.releaseSettings();
  await waitFor(() => expect(observed.settingsReady).toBe(true));
  const core = observed.current!;
  function emit<T extends E>(event: T, data: PassflowEventPayload[T]) {
    act(() => {
      for (const [sub, events] of listeners.get(core) ?? []) {
        if (!events || events.includes(event)) sub.onAuthChange(event, data);
      }
    });
  }
  return { core, emit };
}
const session = () => ({ tokens: authTokens() });
const challenge = { challengeId: 'factor', email, tfaToken: factorAnswer().tfa_token };
describe('REQ-6 writing sign-in history from core events', () => {
  it('adopts and consumes the app cookie at provider load', async () => {
    await mount('google');
    expect(remembered()).toBe('google');
    expect(document.cookie).not.toContain(`passflow_last_method_${appId}=`);
  });
  it.each(['password', 'sign-up'] as const)('%s completion with tokens records other', async (method) => {
    const { core } = await mount();
    localStorage.setItem(key, 'google');
    network.endpoints.set(method === 'password' ? '/auth/login' : '/auth/register', { data: authTokens() });
    await act(async () => {
      const credentials = { email, password: 'fixture-password' };
      if (method === 'password') await core.signIn(credentials);
      else await core.signUp({ user: credentials });
    });
    expect(remembered()).toBe('other');
  });
  it.each([
    ['Google picker', { provider: 'google' }, 'google'],
    ['passkey', {}, 'other'],
    ['SSO', { provider: 'sso' }, 'other'],
    ['magic link', { email }, 'other'],
    ['emailed code', { email }, 'other'],
  ] as const)('%s: only completion records %s', async (_, start, expected) => {
    const { emit } = await mount();
    emit(E.SignInStart, start);
    expect(remembered()).toBeNull();
    emit(E.SignIn, session());
    expect(remembered()).toBe(expected);
  });
  it.each(['SignIn', 'TwoFactorVerified only', 'verifyV2', 'wrong then right', 'abandon'] as const)(
    'native first factor then %s',
    async (ending) => {
      const { emit } = await mount();
      const writes: string[] = [];
      const store = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
        if (this === localStorage && name === key) writes.push(value);
        store.call(this, name, value);
      });
      emit(E.SignInStart, { provider: 'google' });
      emit(E.TwoFactorRequired, challenge);
      expect(remembered()).toBeNull();
      if (ending === 'wrong then right') {
        emit(E.Error, { operation: '2fa.challenge.verify', message: 'Incorrect code' });
        expect(remembered()).toBeNull();
      }
      if (ending !== 'abandon') {
        if (ending !== 'SignIn') emit(E.TwoFactorVerified, session());
        if (ending === 'verifyV2' || ending === 'SignIn') emit(E.SignIn, session());
        expect(remembered()).toBe('google');
      }
      expect(writes).toEqual(ending === 'abandon' ? [] : ['google']);
    },
  );
  it.each(['cookie', 'bff'])('recognizes a %s session from the event without JSON tokens', async (token_delivery) => {
    const { emit } = await mount();
    emit(E.SignInStart, { provider: 'google' });
    // Core exposes delivery mode on the runtime answer, beyond the static Tokens subset.
    const tokens = { token_delivery, access_token: undefined };
    emit(E.SignIn, { tokens });
    expect(remembered()).toBe('google');
  });
  it('a continuation-only event is not evidence even if another session now exists', async () => {
    const { core, emit } = await mount();
    emit(E.SignInStart, { provider: 'google' });
    vi.spyOn(core, 'isAuthenticated').mockReturnValue(true);
    const tokens = { redirect_url: 'https://rp.test/after', access_token: undefined };
    emit(E.SignIn, { tokens });
    expect(remembered()).toBeNull();
  });
  it('a new password attempt replaces an abandoned Google attempt', async () => {
    const { emit } = await mount();
    emit(E.SignInStart, { provider: 'google' });
    emit(E.TwoFactorRequired, challenge);
    emit(E.SignInStart, { email });
    emit(E.SignIn, session());
    expect(remembered()).toBe('other');
  });
  it.each(['refusal', 'refused SSO start', 'sign-out', 'step-up', 'no start', 'other-tab', 'oidc-landing'] as const)(
    '%s does not record a sign-in',
    async (why) => {
      const { core, emit } = await mount();
      localStorage.setItem(key, 'google');
      if (why === 'step-up') vi.spyOn(core, 'isAuthenticated').mockReturnValue(true);
      if (why !== 'no start') emit(E.SignInStart, { email });
      if (why === 'refusal') emit(E.Error, { operation: 'sign-in', message: 'Refused' });
      if (why === 'refused SSO start') emit(E.Error, { operation: 'sso.redirect', message: 'Refused' });
      if (why === 'sign-out') emit(E.SignOut, {});
      emit(E.SignIn, {
        ...session(),
        ...(why === 'other-tab' ? { origin: 'other-tab' as const } : {}),
        ...(why === 'oidc-landing'
          ? { source: 'oidc-landing' as const }
          : why === 'no start'
            ? { source: 'tokens-in-url' as const }
            : {}),
      });
      expect(remembered()).toBe('google');
    },
  );
});
