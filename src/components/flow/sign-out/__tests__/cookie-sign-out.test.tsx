import { PassflowEvent, SignOutFlow, TokenDeliveryMode, useLogout } from '@passflow/react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  type Call,
  deferred,
  expectSessionRequest,
  noContent,
  observe,
  originId,
  page,
  type Reply,
  refused,
  setupText,
  signIn,
  usePage,
} from '../../../../../tests/unit/support/cookie-page';

const logout = '/auth/logout';
const end = '/oidc/end_session';
const info = `${end}/info`;
const saml = 'https://identity.example/logout?relay=once';
const back = 'https://app.example/bye?keep=1&other=2';
const retryText = "We couldn't sign you out. Try again.";
const refusals = [
  { reason: 'server error', reply: refused(500), text: retryText, requests: 1 },
  {
    reason: 'lost network',
    reply: () => {
      throw new TypeError('Offline');
    },
    text: retryText,
    // Since 0.61.1 core sends a cookie logout that got no answer once more.
    requests: 2,
  },
  { reason: 'unlisted origin', reply: refused(403, originId), text: setupText, requests: 1 },
];

async function account(path = '/account') {
  const net = page({ path });
  const { result } = renderHook(() => ({ ...usePage(), logout: useLogout() }), { wrapper: net.Provider });
  const core = await signIn(result);
  const before = core.getParsedTokens()?.id_token?.sub;
  const { events, errors } = observe(core);
  const retained = (requests = 1) => {
    expect(net.calls(logout)).toHaveLength(requests);
    for (const request of net.calls(logout)) {
      expect(request.method).toBe('POST');
      expectSessionRequest(request);
    }
    expect(errors).toHaveLength(1);
    expect(events).not.toContain(PassflowEvent.SignOut);
    expect(result.current.auth.isSignedIn).toBe(true);
    expect(core.isAuthenticated()).toBe(true);
    expect(core.getDeliveryMode()).toBe(TokenDeliveryMode.Cookie);
    expect(core.getParsedTokens()?.id_token?.sub).toBe(before);
    expect(net.navigations).toEqual([]);
  };
  return { net, result, core, retained, events };
}

describe('Signing out through an app', () => {
  it.each(refusals)('useAuth rejects and keeps the account after $reason', async ({ reply, requests }) => {
    const { net, result, retained } = await account();
    net.routes.set(logout, reply);
    await act(async () => {
      await expect(result.current.auth.logout()).rejects.toBeDefined();
    });
    retained(requests);
  });

  it.each(refusals)('useLogout reports false and keeps the account after $reason', async ({ reply, text, requests }) => {
    const { net, result, retained } = await account();
    net.routes.set(logout, reply);
    await act(async () => {
      expect(await result.current.logout.fetch()).toBe(false);
    });
    expect(result.current.logout).toMatchObject({ isLoading: false, isError: true });
    if (text === setupText) expect(result.current.logout.error).toBe(setupText);
    else expect(result.current.logout.error).toMatch(/\S/);
    retained(requests);
  });

  it('clears the error before the next request finishes and returns true on success', async () => {
    const { net, core, result, events } = await account();
    net.routes.set(logout, refused(500));
    await act(async () => {
      expect(await result.current.logout.fetch()).toBe(false);
    });
    expect(result.current.logout.isError).toBe(true);
    expect(result.current.logout.error).toMatch(/\S/);
    const next = deferred<Reply>();
    net.routes.set(logout, next.promise);
    let retry!: Promise<boolean>;
    act(() => {
      retry = result.current.logout.fetch();
    });
    await waitFor(() => expect(net.calls(logout)).toHaveLength(2));
    expect(result.current.logout).toMatchObject({ isLoading: true, isError: false, error: '' });
    expect(result.current.auth.isSignedIn).toBe(true);
    await act(async () => {
      next.resolve(noContent);
      expect(await retry).toBe(true);
    });
    expect(result.current.logout).toMatchObject({ isLoading: false, isError: false, error: '' });
    expect(result.current.auth.isSignedIn).toBe(false);
    expect(core.getDeliveryMode()).toBe(TokenDeliveryMode.JsonBody);
    expect(events.filter((event) => event === PassflowEvent.SignOut)).toHaveLength(1);
  });
});

const confirmation = () => screen.findByRole('button', { name: 'Sign out' });
const infoReply = (csrf_token: string) => ({ data: { csrf_token, app_name: 'Notes' } });
const ended = { data: { redirect_url: back } };
const revoked = { data: { status: 'ok', saml_logout_url: saml } };

function trace(net: ReturnType<typeof page>) {
  return net.requests.filter((r) => [info, logout, end, '/user/logout'].includes(r.path)).map((r) => `${r.method} ${r.path}`);
}

function expectForm(request: Call, csrf_token: string) {
  expect(request).toMatchObject({ origin: location.origin, method: 'POST', body: { confirm: '1', csrf_token } });
  expect(request.headers.get('content-type')).toMatch(/^application\/x-www-form-urlencoded\b/i);
}

async function flow(withUri = true) {
  const query = new URLSearchParams({ client_id: 'notes', state: 'my-state' });
  if (withUri) query.set('post_logout_redirect_uri', back);
  const app = await account(`/web/signout?${query}`);
  app.net.routes.set(info, infoReply('first'));
  app.net.routes.set(end, ended);
  render(<SignOutFlow passflow={app.core} />);
  const button = await confirmation();
  expect(app.net.calls(info)[0]).toMatchObject({ method: 'GET', origin: location.origin });
  return { ...app, button };
}

describe('Sign-out confirmation', () => {
  it.each([
    { withUri: true, answer: revoked, destination: saml },
    { withUri: false, answer: noContent, destination: back },
  ])('waits for logout and the form before leaving for $destination', async ({ withUri, answer, destination }) => {
    const { net, button, events, core } = await flow(withUri);
    const revoke = deferred<Reply>();
    const form = deferred<Reply>();
    net.routes.set(logout, revoke.promise);
    net.routes.set(end, form.promise);

    fireEvent.click(button);
    await waitFor(() => expect(net.calls(logout)).toHaveLength(1));
    expect(trace(net)).toEqual([`GET ${info}`, `POST ${logout}`]);
    const request = net.calls(logout)[0]!;
    expectSessionRequest(request);
    if (withUri) expect(request.body).toMatchObject({ post_logout_redirect_uri: back });
    else expect(request.body ?? {}).not.toHaveProperty('post_logout_redirect_uri');
    expect(net.navigations).toEqual([]);

    await act(async () => {
      revoke.resolve(answer);
    });
    await waitFor(() => expect(net.calls(end)).toHaveLength(1));
    expectForm(net.calls(end)[0]!, 'first');
    expect(net.navigations).toEqual([]);
    await act(async () => {
      form.resolve(ended);
    });
    await waitFor(() => expect(net.navigations).toEqual([destination]));
    expect(trace(net)).toEqual([`GET ${info}`, `POST ${logout}`, `POST ${end}`]);
    expect(events.filter((event) => event === PassflowEvent.SignOut)).toHaveLength(1);
    expect(core.getDeliveryMode()).toBe(TokenDeliveryMode.JsonBody);
  });

  it.each(refusals)(
    'stays on confirmation without ending the page session after $reason',
    async ({ reply, text, requests }) => {
      const { net, button, retained } = await flow();
      net.routes.set(logout, reply);
      fireEvent.click(button);
      expect(await screen.findByText(text, { exact: true })).toBeTruthy();
      expect(screen.queryByText(/Private diagnostic/)).toBeNull();
      expect((await confirmation()).hasAttribute('disabled')).toBe(false);
      expect(net.calls(end)).toEqual([]);
      retained(requests);
    },
  );

  it('renews the form token on the second click without repeating logout or losing the SAML address', async () => {
    const { net, button } = await flow();
    net.routes.set(logout, revoked);
    net.routes.set(end, refused(500));
    fireEvent.click(button);
    expect(await screen.findByText(retryText)).toBeTruthy();
    expectForm(net.calls(end)[0]!, 'first');
    expect(net.navigations).toEqual([]);
    const fresh = deferred<Reply>();
    net.routes.set(info, fresh.promise);
    net.routes.set(end, ended);
    fireEvent.click(await confirmation());
    await waitFor(() => expect(net.calls(info)).toHaveLength(2));
    expect(net.calls(end)).toHaveLength(1);
    expect(net.navigations).toEqual([]);
    await act(async () => {
      fresh.resolve(infoReply('second'));
    });
    await waitFor(() => expect(net.navigations).toEqual([saml]));
    expect(trace(net)).toEqual([`GET ${info}`, `POST ${logout}`, `POST ${end}`, `GET ${info}`, `POST ${end}`]);
    expectForm(net.calls(end)[1]!, 'second');
  });

  it('ends only the page session when no Passflow client is supplied', async () => {
    const net = page({ path: '/web/signout?client_id=notes' });
    net.routes.set(info, infoReply('standalone'));
    net.routes.set(end, ended);
    render(<SignOutFlow />);
    fireEvent.click(await confirmation());
    await waitFor(() => expect(net.navigations).toEqual([back]));
    expect(trace(net)).toEqual([`GET ${info}`, `POST ${end}`]);
    expectForm(net.calls(end)[0]!, 'standalone');
  });
});
