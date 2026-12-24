import {
  PassflowEvent,
  readAuthLevel,
  TokenDeliveryMode,
  useAuthLevel,
  useMembership,
  useSessionExpired,
  useUser,
} from '@passflow/react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { Fragment, type PropsWithChildren } from 'react';
import { describe, expect, it } from 'vitest';
import {
  claims,
  closeClient,
  cookie,
  credentials,
  deferred,
  json,
  observe,
  originId,
  page,
  type Reply,
  ready,
  refused,
  signIn,
  tenant,
  usePage,
} from '../../../tests/unit/support/cookie-page';

const none = { value: 0, name: 'None' };
const single = { value: 1, name: 'Single-factor' };
const multi = { value: 2, name: 'Multi-factor' };
const profile = { id: 'reader', email: credentials.email, phone: '+12025550123' };

// This is the documented structural input, not a replacement for a mounted SDK.
describe('Reading a sign-in level outside React', () => {
  const legacy = {
    hostedSession: undefined,
    isAuthenticated: () => true,
    getParsedTokens: () => ({ id_token: claims('2'), access_token: claims('1') }),
  };
  it('accepts an older reader without a delivery mode and reads the access level', () => {
    expect(readAuthLevel(legacy)).toEqual(single);
  });
  it('uses the ID level in cookie mode even if an access claim disagrees', () => {
    const reader = { ...legacy, getDeliveryMode: () => TokenDeliveryMode.Cookie };
    expect(readAuthLevel(reader)).toEqual(multi);
  });
  it('does not display the strength of a signed-out cookie session', () => {
    const reader = { ...legacy, isAuthenticated: () => false, getDeliveryMode: () => TokenDeliveryMode.Cookie };
    expect(readAuthLevel(reader)).toEqual(none);
  });
});

function useIdentity() {
  return { ...usePage(), level: useAuthLevel(), user: useUser(), membership: useMembership(), expiry: useSessionExpired() };
}

it('shows the ID level after cookie sign-in without an access token', async () => {
  const net = page();
  const { result } = renderHook(useIdentity, { wrapper: net.Provider });
  const core = await signIn(result);
  expect(core.getParsedTokens()?.access_token).toBeUndefined();
  expect(result.current.level).toEqual(multi);
});

it('shows the access level rather than a stronger ID claim after JSON sign-in', async () => {
  const net = page({ settings: { token_delivery: 'json_body' } });
  net.routes.set('/auth/login', { data: json() });
  const { result } = renderHook(useIdentity, { wrapper: net.Provider });
  await signIn(result);
  expect(result.current.level).toEqual(single);
});

it('exposes the subject, email and phone from the cookie session’s ID token', async () => {
  const net = page();
  const { result } = renderHook(useIdentity, { wrapper: net.Provider });
  await signIn(result);
  expect(result.current.user).toEqual(profile);
});

it('keeps the user on the page when refresh reports a setup error', async () => {
  const net = page({ path: '/account' });
  const expired: string[] = [];
  const { result } = renderHook(
    () => ({
      ...usePage(),
      expiry: useSessionExpired({ onSessionExpired: (reason) => expired.push(reason) }),
    }),
    { wrapper: net.Provider },
  );
  const core = await signIn(result);
  const { events, errors } = observe(core);
  net.routes.set('/auth/refresh', refused(403, originId));

  await act(async () => {
    await expect(core.refreshToken()).rejects.toBeDefined();
  });

  expect(errors).toMatchObject([{ refresh: { classification: 'setup', willRetry: false } }]);
  expect(events).not.toContain(PassflowEvent.SessionExpired);
  expect(events).not.toContain(PassflowEvent.SignOut);
  expect(core.isAuthenticated()).toBe(true);
  expect(result.current.auth).toMatchObject({ isSignedIn: true, isSessionExpired: false });
  expect(result.current.expiry.isSessionExpired).toBe(false);
  expect(expired).toEqual([]);
  expect(net.navigations).toEqual([]);
  expect(location.pathname).toBe('/account');
});

async function unavailableReload() {
  const net = page();
  const first = renderHook(usePage, { wrapper: net.Provider });
  const previous = await signIn(first.result);
  first.unmount();
  closeClient(previous);
  const check = deferred<Reply>();
  net.routes.set('/user/me', check.promise);
  let phase = 'pending';
  const { result, rerender } = renderHook(useIdentity, {
    wrapper: ({ children }: PropsWithChildren) => (
      <net.Provider>
        <Fragment key={phase}>{children}</Fragment>
      </net.Provider>
    ),
  });
  const core = await ready(result);
  await waitFor(() => expect(net.calls('/user/me').length).toBeGreaterThan(0));
  const { events } = observe(core);
  expect(core.isAuthenticated()).toBe(true);
  expect(result.current.auth.isSignedIn).toBe(true);

  await act(async () => {
    check.resolve(refused(500));
  });
  await waitFor(() => expect(core.isAuthenticated()).toBe(false));
  expect(events).toEqual([]);
  expect(result.current.auth.isSignedIn).toBe(true);

  // The 5xx is silent, so isSignedIn cannot follow yet; readers mounted now do read core's answer.
  // Mount fresh readers on the same client so the pending check's identity
  // cannot satisfy the restoration assertions without an update.
  phase = 'unavailable';
  rerender();
  expect(result.current.core).toBe(core);
  expect(result.current.user.id).toBeUndefined();
  expect(result.current.membership).toBeUndefined();
  expect(result.current.level).toEqual(none);
  events.length = 0;
  return { net, result, core, events };
}

function sessionChanges(events: PassflowEvent[]) {
  return events.filter((event) =>
    [
      PassflowEvent.SignIn,
      PassflowEvent.Register,
      PassflowEvent.SignOut,
      PassflowEvent.SessionExpired,
      PassflowEvent.Refresh,
      PassflowEvent.SessionRestored,
    ].includes(event),
  );
}

// Session state
describe('Session changes without another sign-in', () => {
  it('restores the account, membership and assurance level from SessionRestored alone after an unavailable check', async () => {
    const { net, result, core, events } = await unavailableReload();
    net.routes.set('/user/me', { data: { id: 'reader', email: credentials.email } });
    await act(async () => {
      expect(await core.restoreSession()).toBe(true);
    });
    expect(core.isAuthenticated()).toBe(true);
    await waitFor(() => expect(result.current.auth.isSignedIn).toBe(true));
    expect(sessionChanges(events)).toEqual([PassflowEvent.SessionRestored]);
    expect(result.current.user).toEqual(profile);
    expect(result.current.level).toEqual(multi);
    expect(result.current.membership?.raw).toEqual([tenant]);
    expect(result.current.auth.isSessionExpired).toBe(false);
    expect(result.current.expiry.isSessionExpired).toBe(false);
  });

  it('shows the session when a refresh succeeds after an unavailable reload check', async () => {
    const { net, result, core, events } = await unavailableReload();
    net.routes.set('/auth/refresh', { data: cookie('3') });
    await act(async () => {
      await core.refreshToken();
    });
    expect(sessionChanges(events)).toEqual([PassflowEvent.Refresh]);
    expect(core.isAuthenticated()).toBe(true);
    expect(result.current.auth.isSignedIn).toBe(true);
  });

  it('stops showing a JSON session when its refresh switches to cookies without an ID token', async () => {
    const net = page({ settings: { token_delivery: 'json_body' } });
    net.routes.set('/auth/login', { data: json() });
    const { result } = renderHook(usePage, { wrapper: net.Provider });
    const core = await signIn(result);
    const { events } = observe(core);
    net.routes.set('/auth/refresh', { data: { token_delivery: 'cookie', cookies: ['access', 'refresh'], expires_in: 3600 } });
    await act(async () => {
      await core.refreshToken();
    });
    expect(sessionChanges(events)).toEqual([PassflowEvent.Refresh]);
    expect(core.isAuthenticated()).toBe(false);
    expect(result.current.auth.isSignedIn).toBe(false);
  });
});
