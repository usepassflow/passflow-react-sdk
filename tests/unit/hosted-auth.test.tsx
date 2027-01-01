import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SignOutFlow } from '@/components/flow/sign-out';
import { followParentAnswer } from '@/components/provider/passflow-provider';
import { appId } from '@/components/provider/__tests__/support/federated-harness';
import { useAuth } from '@/hooks/use-auth';
import { useAuthLevel } from '@/hooks/use-auth-level';
import { useMembership } from '@/hooks/use-membership';
import { usePassflow } from '@/hooks/use-passflow';
import { useSignIn } from '@/hooks/use-signin';
import { useUser } from '@/hooks/use-user';
import { startHostedSignIn } from '@/utils/hosted-sign-in';
import {
  accepted, calls, credentials, infoPath, openPage, person, provider, settings, signedOut,
} from './support/hosted-page';
import { scenario } from './support/hosted-scenarios';

describe(scenario('Exchange headers'), () => {
  it.each([true, false])('sends proof only with cookie mode enabled (%s)', async (enabled) => {
    const net = openPage('/web/signin', '?appid=' + appId + '&parent_challenge_id=login', person(), enabled);
    net.endpoints.set('/oidc/requests/login', { data: { request_id: 'login', redirect_uri: 'https://rp.example/cb' } });
    const path = '/auth/session/exchange';
    const redirect_url = 'https://rp.example/cb?code=answer';
    net.endpoints.set(path, { data: { redirect_url } });
    render(<p>The form</p>, { wrapper: provider({ hostedSession: enabled || undefined, signInRequired: enabled }) });
    await net.releaseSettings(settings(net));
    await waitFor(() => expect(net.forwards).toEqual([redirect_url]));
    expect(calls(net, path)).toHaveLength(1);
    const [request] = calls(net, path);
    const headers = new Headers(request!.headers);
    const device = Object.entries({ ...localStorage, ...sessionStorage }).find(([key]) => /passflowDeviceId/i.test(key))?.[1];
    if (enabled) expect(device).toBeTruthy();
    expect(request!.method.toUpperCase()).toBe('POST');
    expect(headers.get('X-Passflow-CSRF')).toBe(enabled ? '1' : null);
    expect(headers.get('X-Passflow-DeviceID')).toBe(enabled ? device : null);
    expect(calls(net, infoPath)).toEqual([]);
  });
});

it(scenario('Owned answer') + ': accepts password authentication but never follows the answer as a parent', async () => {
  const net = openPage('/web/signin', '', signedOut);
  const { result } = renderHook(() => ({ auth: useAuth(), signIn: useSignIn(), core: usePassflow() }), {
    wrapper: provider(),
  });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current.auth.isSessionLoading).toBe(false));
  expect(result.current.auth.isAuthenticated()).toBe(false);
  net.endpoints.set('/auth/login', accepted);
  net.endpoints.set(infoPath, person());
  await act(async () => {
    expect(await result.current.signIn.fetch(credentials, 'password')).toBe('signed-in');
  });
  expect(result.current.auth.isAuthenticated()).toBe(true);
  expect(result.current.auth.isSignedIn).toBe(true);
  expect((await result.current.core.getTokens(false))?.access_token).toBeUndefined();
  expect(followParentAnswer({ hosted_session: true, redirect_url: 'https://other.example' })).toBe('none');
  expect(net.forwards).toEqual([]);
});

it(scenario('Identity projection') + ': shows only the subject and level through elevation and sign-out', async () => {
  const net = openPage('/web/bank-lock');
  const { result } = renderHook(() => ({
    user: useUser(), level: useAuthLevel(), membership: useMembership(), core: usePassflow(),
  }), { wrapper: provider() });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current.user).toEqual({ id: 'reader' }));
  expect(result.current.level.value).toBe(1);
  expect(result.current.membership).toBeUndefined();
  const read = async () => {
    await act(async () => { await result.current.core.hostedSession!.refresh(); });
  };
  net.endpoints.set(infoPath, person('reader', '3'));
  await read();
  expect(result.current.level.value).toBe(3);
  expect(result.current.user).toEqual({ id: 'reader' });
  expect(result.current.membership).toBeUndefined();
  net.endpoints.set(infoPath, signedOut);
  await read();
  expect(result.current.level.value).toBe(0);
  expect(result.current.user).toEqual({});
  expect(result.current.membership).toBeUndefined();
});

describe(scenario('Sign-out boundary'), () => {
  it.each([true, false])('leaves via the server, with passflow prop %s', async (supply) => {
    const net = openPage('/web/signout', '?client_id=login');
    const redirect_url = 'https://provider.example/leave?keep=1';
    net.endpoints.set('/oidc/end_session/info', { data: { csrf_token: 'proof', app_name: 'Notes' } });
    net.endpoints.set('/oidc/end_session', { data: { redirect_url } });
    function Page() {
      const core = usePassflow();
      return supply ? <SignOutFlow passflow={core} /> : <SignOutFlow />;
    }
    render(<Page />, { wrapper: provider() });
    await net.releaseSettings(settings(net));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(net.forwards).toEqual([redirect_url]));
    expect(calls(net, '/oidc/end_session')).toHaveLength(1);
    expect(calls(net, '/user/logout')).toEqual([]);
  });
});

it(scenario('No nested redirect') + ': rejects without storing a return path or leaving', async () => {
  const net = openPage('/web/bank-lock', '?keep=1', person(), 'reject-auth-redirect');
  const { result } = renderHook(usePassflow, { wrapper: provider() });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current.isAuthenticated()).toBe(true));
  const stored = () => [Object.entries(localStorage), Object.entries(sessionStorage)];
  const before = stored();
  const requests = net.requests.length;
  const address = window.location.href;
  await expect(startHostedSignIn(result.current)).rejects.toMatchObject({ id: 'error.hosted_session.unsupported' });
  expect(net.requests).toHaveLength(requests);
  expect(window.location.href).toBe(address);
  expect(stored()).toEqual(before);
  expect(net.forwards).toEqual([]);
});
