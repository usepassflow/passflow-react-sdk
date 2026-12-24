import { Providers } from '@passflow/core';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { appId, jwt, writeSlot } from '@/components/provider/__tests__/support/federated-harness';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useAuth } from '@/hooks/use-auth';
import { useProvider } from '@/hooks/use-provider';
import { useSignIn } from '@/hooks/use-signin';
import { useSignUp } from '@/hooks/use-signup';
import { clearInvitationReturn, plainReturnEnd, readInvitationReturn, storeInvitationReturn } from '@/utils/invitation-return';
import { flow } from './support/hosted-flow';
import { accepted, calls, credentials, failure, openPage, provider, settings } from './support/hosted-page';

const address = 'https://app.example/after?keep=one#section';
const invitation = jwt({ redirect_url: address, passflow_tm: { t1: { tenant_id: 't1', groups: {} } } });
const minutes = (count: number) => count * 60_000;

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the invitation address kept over a redirect', () => {
  it('is read once, and never holds the token', () => {
    storeInvitationReturn(invitation);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(invitation);
    expect(readInvitationReturn()).toEqual({ address, tenantId: 't1', plain: false });
    clearInvitationReturn();
    expect(readInvitationReturn()).toBeUndefined();
    expect(sessionStorage).toHaveLength(0);
  });

  it.each([undefined, 'unreadable', jwt({})])('is removed by a start with no address to keep: %s', (token) => {
    storeInvitationReturn(invitation);
    storeInvitationReturn(token);
    expect(readInvitationReturn()).toBeUndefined();
  });

  it('is removed by clear', () => {
    storeInvitationReturn(invitation);
    clearInvitationReturn();
    expect(readInvitationReturn()).toBeUndefined();
  });

  it.each([[9, true], [11, false]])('after %s minutes counts: %s', (age, counts) => {
    vi.useFakeTimers();
    storeInvitationReturn(invitation);
    vi.advanceTimersByTime(minutes(age));
    expect(readInvitationReturn()?.address).toBe(counts ? address : undefined);
  });

  it('ignores a storage that throws', () => {
    for (const name of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, name).mockImplementation(() => {
        throw new Error('blocked');
      });
    }
    expect(() => storeInvitationReturn(invitation)).not.toThrow();
    expect(() => clearInvitationReturn()).not.toThrow();
    expect(readInvitationReturn()).toBeUndefined();
  });
});

const live = (sub: string, authTime: number) => ({
  status: 'signed-in' as const,
  session: { sub, authTime, acr: '1', amr: [], methods: [], expiresAt: 9 },
});

describe('a return with nothing added to the landing', () => {
  const target = location.origin + '/web/keys?a=one two';
  const landing = location.origin + '/web/signin?appid=app&redirectto=' + encodeURIComponent(target);
  const visit = (query: Record<string, string>) =>
    history.replaceState(null, '', '/web/signin?' + new URLSearchParams(query));
  const own = { appid: 'app', redirectto: target };
  afterEach(() => history.replaceState(null, '', '/'));

  it.each([
    ['the landing, encoded again', own, true],
    ['another app', { ...own, appid: 'other' }, false],
    ['another target', { ...own, redirectto: target + '3' }, false],
    ['no target', { appid: 'app' }, false],
    ['an error', { ...own, error: 'access_denied' }, false],
    ['an invitation', { ...own, invite_token: 'x' }, false],
  ] as const)('at %s', (_name, query, plain) => {
    storeInvitationReturn(invitation, landing, { status: 'signed-out' });
    visit(query);
    expect(readInvitationReturn()?.plain).toBe(plain);
  });

  it.each([
    ['nobody before', { status: 'signed-out' as const }, live('one', 1), true],
    ['the same session', live('one', 1), live('one', 1), false],
    ['a new session of the same person', live('one', 1), live('one', 2), true],
    ['another person', live('one', 1), live('two', 1), true],
    ['no session now', live('one', 1), { status: 'signed-out' as const }, false],
    ['an unknown session before', { status: 'loading' as const }, live('one', 1), false],
  ])('with %s', (_name, before, now, used) => {
    storeInvitationReturn(invitation, landing, before);
    visit(own);
    const end = plainReturnEnd(readInvitationReturn(), now);
    expect(end?.address).toBe(used ? address : undefined);
    expect(end?.isInferred).toBe(used || undefined);
  });
});

describe('the page a redirect start comes back to', () => {
  const query = '?appid=' + appId + '&redirectto=' + encodeURIComponent(location.origin + '/web/signin');
  const joined = 'https://app.example/after?keep=one&joined_tenant_id=t1#section';

  async function comeBack(pkce: boolean) {
    const net = openPage('/web/signin', pkce ? query + '&code=landing-code&user_state=state' : query);
    if (pkce) writeSlot();
    storeInvitationReturn(invitation, location.origin + '/web/signin' + query, { status: 'signed-out' });
    const Provider = provider();
    render(<Provider><PassflowFlow pathPrefix='/web' /></Provider>);
    await net.releaseSettings({ ...settings(net), pkce_enabled: pkce });
    if (pkce) await net.releaseExchange(accepted.data);
    return net;
  }

  it('forgets the invitation in the storage at page load', async () => {
    await comeBack(false);
    expect(readInvitationReturn()).toBeUndefined();
  });

  it.each([['off', false], ['on', true]] as const)("opens the invitation's address with PKCE %s", async (_name, pkce) => {
    const net = await comeBack(pkce);
    await waitFor(() => expect(net.forwards).toEqual([joined]));
    expect(calls(net, '/auth/redirect/check').map(({ body }) => body.redirect_url)).toEqual([address]);
  });
});

const useStarts = () => ({
  auth: useAuth(), settings: useAppSettings(), provider: useProvider(), signIn: useSignIn(), signUp: useSignUp(),
});

async function open(hosted = true) {
  const net = openPage('/web/signin', '', undefined, hosted);
  const { result } = renderHook(useStarts, { wrapper: hosted ? flow() : provider({ hostedSession: undefined }) });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current.settings.appSettings).toBeTruthy());
  if (hosted) await waitFor(() => expect(result.current.auth.isSignedIn).toBe(true));
  return { net, result };
}

describe('sign-in starts on the hosted page', () => {
  it('a redirect start keeps its invitation, and a plain one after it forgets it', async () => {
    const { result } = await open();
    act(() => result.current.provider.federatedWithRedirect(Providers.google, invitation));
    expect(readInvitationReturn()).toMatchObject({ address, tenantId: 't1' });
    storeInvitationReturn(invitation);
    act(() => result.current.provider.federatedWithRedirect(Providers.google));
    expect(readInvitationReturn()).toBeUndefined();
  });

  it.each(['signIn', 'signUp'] as const)('%s forgets it, also when refused', async (name) => {
    const { net, result } = await open();
    storeInvitationReturn(invitation);
    net.endpoints.set('/auth/login', failure(400));
    net.endpoints.set('/auth/register', failure(400));
    await act(async () => {
      if (name === 'signIn') await result.current.signIn.fetch(credentials, 'password');
      else await result.current.signUp.fetch({ user: credentials }, 'password');
    });
    expect(readInvitationReturn()).toBeUndefined();
  });

  it("an app's own page keeps nothing", async () => {
    const { result } = await open(false);
    act(() => result.current.provider.federatedWithRedirect(Providers.google, invitation));
    expect(readInvitationReturn()).toBeUndefined();
  });
});
