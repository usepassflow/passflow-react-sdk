import { type Passflow, PassflowEvent, PassflowFlow, useAppSettings } from '@passflow/react';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import { type PropsWithChildren, useLayoutEffect } from 'react';
import { describe, expect, it } from 'vitest';
import { cookie, deferred, json, observe, page, type Reply, usePage } from '../../../../tests/unit/support/cookie-page';
import { APP_ID, TARGET } from '../../../../tests/unit/support/handoff-harness';

// Session state. A hosted *return* is distinct from starting hosted
// sign-in in a cookie app, and from running the provider with hostedSession.
const returns = [
  { name: 'federated', endpoint: '/auth/pkce_exchange', slot: 'passflow_federated_pkce', query: 'user_state=state' },
  { name: 'hosted', endpoint: '/oidc/token', slot: 'passflow_oidc_pkce', query: 'state=state' },
] as const;
const scopes = ['openid', 'email', 'offline'];

async function landing(route: (typeof returns)[number], mode: 'json_body' | 'cookie') {
  const path = '/web/signin';
  const query = new URLSearchParams({ appid: APP_ID, code: 'landing-code', redirectto: TARGET });
  const net = page({
    path: `${path}?${query}&${route.query}`,
    provider: { parseQueryParams: true },
    settings: { pkce_enabled: true, public_client: true, token_delivery: mode, defaults: { scopes } },
  });
  // The same pre-departure browser fixture as federated-return-on-flow-root.spec.ts.
  sessionStorage.setItem(
    route.slot,
    JSON.stringify({
      verifier: `verifier-${'v'.repeat(43)}`,
      clientId: APP_ID,
      state: 'state',
      scopes: ['openid'],
      redirectUri: location.origin + path,
      expiresAt: Date.now() + 600_000,
    }),
  );
  const settings = deferred<Reply>();
  const exchange = deferred<Reply>();
  net.routes.set('/app/settings', settings.promise);
  net.routes.set(route.endpoint, exchange.promise);
  net.routes.set('/auth/redirect/check', { data: { redirect_url: TARGET } });
  const committed: Passflow[] = [];
  const { result, rerender } = renderHook(
    () => {
      const session = usePage();
      const { scopes } = useAppSettings();
      useLayoutEffect(() => {
        committed.push(session.core);
      }, [session.core]);
      return { ...session, scopes };
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <net.Provider>
          <PassflowFlow pathPrefix='/web' federatedLanding='login-page' successAuthRedirect={TARGET} />
          {children}
        </net.Provider>
      ),
    },
  );
  const original = result.current.core;
  await waitFor(() => expect(net.calls(route.endpoint)).toHaveLength(1));
  const { events } = observe(original);

  await act(async () => {
    settings.resolve({ data: net.settings });
  });
  await waitFor(() => expect(result.current.appSettings).toBeTruthy());
  expect(committed.length).toBeGreaterThan(0);
  for (const client of committed) expect(client).toBe(original);
  expect(result.current.auth.isSignedIn).toBe(false);
  expect(net.navigations).toEqual([]);

  async function finish(data: object) {
    await act(async () => {
      exchange.resolve({ data });
    });
    await waitFor(() => expect(events.some((e) => e === PassflowEvent.SignIn || e === PassflowEvent.Error)).toBe(true));
    await waitFor(() => expect(result.current.scopes).toEqual(scopes));
    rerender();
    expect(net.calls(route.endpoint)).toHaveLength(1);
  }
  return { net, result, finish, rerender, events };
}

describe.each(returns)('A $name return while settings are loading', (route) => {
  const supported: Array<'cookie' | 'json_body'> = route.name === 'hosted' ? ['json_body'] : ['cookie', 'json_body'];
  it.each(supported)(
    'keeps one client through exchange, applies scopes and returns once with a live %s session',
    async (mode) => {
      const { net, result, finish, rerender } = await landing(route, mode);
      await finish(mode === 'cookie' ? cookie() : json());
      await waitFor(() => expect(net.navigations).toEqual([TARGET]));
      rerender();
      expect(result.current.core.isAuthenticated()).toBe(true);
      expect(result.current.core.getDeliveryMode()).toBe(mode);
      expect(result.current.auth.isSignedIn).toBe(true);
      expect(result.current.core.getParsedTokens()?.id_token?.sub).toBe('reader');
      expect(net.navigations).toEqual([TARGET]);
      expect(net.calls(route.endpoint)).toHaveLength(1);
    },
  );

  if (route.name === 'hosted') {
    it('refuses a hosted cookie return with one error, no session and no navigation', async () => {
      const { net, result, finish, rerender, events } = await landing(route, 'cookie');
      await finish(cookie());
      expect(net.navigations).toEqual([]);
      rerender();
      expect(events.filter((event) => event === PassflowEvent.Error)).toHaveLength(1);
      expect(events).not.toContain(PassflowEvent.SignIn);
      expect(result.current.core.isAuthenticated()).toBe(false);
      expect(result.current.auth.isSignedIn).toBe(false);
      expect(net.navigations).toEqual([]);
      expect(net.calls(route.endpoint)).toHaveLength(1);
    });
  }

  it('does not leave for the app when the exchange leaves the current client signed out', async () => {
    const { net, result, finish } = await landing(route, 'cookie');
    // Without openid there is no ID token, so even a 200 with cookies cannot identify a user.
    await finish({ token_delivery: 'cookie', cookies: ['access', 'refresh'], expires_in: 3600 });
    if (route.name === 'federated') {
      expect(await screen.findByText('Sign-in failed. Start again.', { exact: true })).toBeTruthy();
    }
    expect(result.current.core.isAuthenticated()).toBe(false);
    expect(result.current.auth.isSignedIn).toBe(false);
    expect(net.navigations).toEqual([]);
  });
});
