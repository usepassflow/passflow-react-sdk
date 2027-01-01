import { Passflow } from '@passflow/core';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { UpgradeProvider, type UpgradeProviderProps } from '@/components/provider/upgrade-provider';
import type { UpgradeDialogProps } from '@/components/ui/upgrade-dialog';
import { UPGRADE_REDIRECT_FAILED_DETAIL } from '@/components/ui/upgrade-dialog/state-mapping';
import { initialState, PassflowContext, type UpgradeContextValue } from '@/context';
import { useUpgrade } from '@/hooks';
import { setupErrorMessage } from '@/utils/auth-error';
import { appSettingsFixture } from '../../../../tests/unit/support/passflow-fixtures';
import { appId, authTokens, installLandingEnvironment, jwt } from './support/federated-harness';

const disposers: Array<() => void> = [];
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
});

type Options = {
  mode?: 'json_body' | 'cookie';
  hasRefresh?: boolean;
  challenge?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  methods?: unknown;
  props?: Partial<UpgradeProviderProps>;
  /** Claims of the access token. */
  claims?: Record<string, unknown>;
};

type FailedStart = { settings?: null; blocksStorage?: boolean };

/** An app page at /account whose session is at level 1, and whose API asks for a step-up. */
const openPage = ({ mode = 'json_body', hasRefresh = false, challenge, settings, methods, props, claims }: Options = {}) => {
  const network = installLandingEnvironment({ pathname: '/account', search: '?tab=keys' });
  disposers.push(() => network.restore());
  const { refresh_token, id_token } = authTokens();
  if (mode === 'cookie') {
    localStorage.setItem(`passflow_id_token:${appId}`, id_token);
    localStorage.setItem(`passflow_delivery_mode:${appId}`, 'cookie');
  } else {
    localStorage.setItem('access', jwt({ type: 'access', scopes: ['openid', 'email'], acr: '1', ...claims }));
    localStorage.setItem('id_token', id_token);
    if (hasRefresh) localStorage.setItem('refresh', refresh_token);
  }
  network.endpoints.set('/app/settings', {
    data: { ...appSettingsFixture, id: appId, pkce_enabled: false, public_client: true, ...settings },
  });
  if (methods) network.endpoints.set('/v2/user/2fa/methods', { data: methods });
  network.endpoints.set('/api/orders', {
    status: 403,
    data: challenge ?? { error: 'upgrade_required', acr_values: '2', max_age: 600, available_factors: ['totp'] },
  });
  const passflow = new Passflow({ url: 'https://auth.example.com', appId, parseQueryParams: false });
  disposers.push(() => passflow.dispose());
  expect(passflow.getDeliveryMode()).toBe(mode);
  const seen: { dialog?: UpgradeDialogProps; upgrade?: UpgradeContextValue } = {};
  const Probe = () => {
    seen.upgrade = useUpgrade();
    return null;
  };
  render(
    <PassflowContext.Provider value={{ state: initialState, dispatch: () => undefined, passflow }}>
      <UpgradeProvider
        backend='/api'
        interceptFetch
        {...props}
        renderDialog={(dialog) => {
          seen.dialog = dialog;
          return null;
        }}
      >
        <Probe />
      </UpgradeProvider>
    </PassflowContext.Provider>,
  );
  return { network, seen };
};

const startsOf = (forwards: string[]) => forwards.map((href) => new URL(href));

// The new level comes with a token refresh, so without a refresh token the code would be asked for in vain.
it.each([
  ['json_body', true],
  ['cookie', false],
] as const)('delivery %s, refresh token stored: %s, asks for the factor in place', async (mode, hasRefresh) => {
  const { network, seen } = openPage({ mode, hasRefresh });
  act(() => void fetch('/api/orders'));
  await waitFor(() => expect(seen.dialog?.state.kind).toBe('challenge'));
  expect(network.forwards).toEqual([]);
});

it('with no refresh token the person logs in again, and the login asks for the level of the challenge', async () => {
  const { network, seen } = openPage();
  act(() => void fetch('/api/orders'));
  await waitFor(() => expect(network.forwards).toHaveLength(1));
  const [start] = startsOf(network.forwards);
  expect(start?.pathname).toBe('/oidc/authorize');
  expect(start?.searchParams.get('acr_values')).toBe('2');
  expect(start?.searchParams.get('max_age')).toBe('0');
  expect(sessionStorage.getItem('passflow_return_to')).toBe('/account?tab=keys');
  expect(seen.dialog?.open).toBe(false);
});

it('back at level 1 nothing starts by itself, and the next press asks for the level again', async () => {
  const { network } = openPage();
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
  expect(network.forwards).toEqual([]);
  await act(async () => void (await fetch('/api/orders')));
  await waitFor(() => expect(network.forwards).toHaveLength(1));
  await act(async () => void (await fetch('/api/orders')));
  await waitFor(() => expect(network.forwards).toHaveLength(2));
  expect(startsOf(network.forwards).map((start) => start.searchParams.get('acr_values'))).toEqual(['2', '2']);
});

it('says so when the app is not set up for the login page that can ask for the level', async () => {
  const { network, seen } = openPage({ settings: { public_client: false } });
  act(() => void fetch('/api/orders'));
  await waitFor(() => expect(seen.dialog?.state).toMatchObject({ kind: 'unavailable', detail: setupErrorMessage }));
  expect(network.forwards).toEqual([]);
});

it.each([
  ['the app settings cannot be read', { settings: null }],
  ['the browser blocks sessionStorage', { blocksStorage: true }],
] as const)('says that the login page cannot be opened when %s', async (_case, { settings, blocksStorage }: FailedStart) => {
  const { network, seen } = openPage();
  if (settings === null) network.endpoints.set('/app/settings', { status: 500, data: {} });
  if (blocksStorage) {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    disposers.push(() => blocked.mockRestore());
  }
  act(() => void fetch('/api/orders'));
  await waitFor(() =>
    expect(seen.dialog?.state).toMatchObject({ kind: 'unavailable', detail: UPGRADE_REDIRECT_FAILED_DETAIL }),
  );
  expect(network.forwards).toEqual([]);
});

it("a challenge with a level goes past the app's own sign-in, which cannot ask for it", async () => {
  const signIn = vi.fn();
  const { network } = openPage({ props: { signIn } });
  act(() => void fetch('/api/orders'));
  await waitFor(() => expect(network.forwards).toHaveLength(1));
  expect(signIn).not.toHaveBeenCalled();
});

it("a challenge that asks only for a recent login opens the app's own sign-in", async () => {
  const signIn = vi.fn();
  const { network } = openPage({
    props: { signIn },
    challenge: { error: 'upgrade_required', max_age: 600, available_factors: ['totp'] },
  });
  act(() => void fetch('/api/orders'));
  await waitFor(() => expect(signIn).toHaveBeenCalledOnce());
  expect(network.forwards).toEqual([]);
});

const secondsAgo = (seconds: number) => Math.floor(Date.now() / 1000) - seconds;
/** Passflow's own answer to adding a passkey with an old login: it names no level. */
const recentLogin = { error: 'upgrade_required', max_age: 600, available_factors: ['passkey'], sign_in_required: false };
const levelTwo = { error: 'upgrade_required', acr_values: '2', available_factors: ['totp'] };
const withPasskey = 'Your last login is not enough for this. Log in with your passkey.';
const withTotp = 'Your last login is not enough for this. Log in with your authenticator app.';

// These logins are not told a level, so the same one could be opened again and again without a word.
it.each([
  ['the handler', 'onSignInRequired', { acr: '1', iat: secondsAgo(60) }, recentLogin, withPasskey, {}],
  ['the sign-in screen', 'signIn', { acr: '1', iat: secondsAgo(60) }, recentLogin, withPasskey, {}],
  [
    'the handler, after a company login',
    'onSignInRequired',
    { iat: secondsAgo(60), auth_time: secondsAgo(9000) },
    recentLogin,
    withPasskey,
    {},
  ],
  [
    'the handler, with a level',
    'onSignInRequired',
    { acr: '1', iat: secondsAgo(60) },
    levelTwo,
    withTotp,
    { acrValues: '2', level: 2 },
  ],
] as const)(
  'a recent login that was not enough: the panel says what helps, and its button opens %s',
  async (_case, prop, claims, challenge, message, required) => {
    const open = vi.fn();
    const { network, seen } = openPage({ props: { [prop]: open }, claims, challenge });
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
    expect(seen.dialog?.open).toBe(false);
    for (const press of [1, 2]) {
      act(() => void fetch('/api/orders'));
      await waitFor(() => expect(seen.dialog?.state).toMatchObject({ kind: 'insufficient', message, required }));
      expect(open).toHaveBeenCalledTimes(press - 1);
      const { state } = seen.dialog ?? {};
      act(() => void (state?.kind === 'insufficient' && state.onSignIn?.()));
      expect(open).toHaveBeenCalledTimes(press);
      expect(seen.dialog?.open).toBe(false);
    }
    expect(network.forwards).toEqual([]);
  },
);

it.each([
  [['passkey', 'totp'], 'Your last login is not enough for this. Log in with your passkey or authenticator app.'],
  [['recovery_codes'], 'Your last login is not enough for this. Log in with your second factor.'],
])('the panel names the factors on offer: %s', async (available_factors, message) => {
  const { seen } = openPage({
    props: { onSignInRequired: vi.fn() },
    claims: { iat: secondsAgo(60) },
    challenge: { ...recentLogin, available_factors },
  });
  act(() => void fetch('/api/orders'));
  await waitFor(() => expect(seen.dialog?.state).toMatchObject({ kind: 'insufficient', message }));
});

it.each([
  ['the login is older than the max_age', { acr: '1', iat: secondsAgo(700) }, recentLogin],
  ['the login is old and there is no max_age', { acr: '1', iat: secondsAgo(700) }, levelTwo],
  [
    'the level is reached and only the login is old',
    { acr: '2', iat: secondsAgo(60), auth_time: secondsAgo(700) },
    { ...levelTwo, max_age: 600 },
  ],
  ['the token does not say when it was made', { acr: '1' }, recentLogin],
])("the app's onSignInRequired is called at once when %s", async (_case, claims, challenge) => {
  const onSignInRequired = vi.fn();
  openPage({ props: { onSignInRequired }, claims, challenge });
  act(() => void fetch('/api/orders'));
  await waitFor(() => expect(onSignInRequired).toHaveBeenCalledOnce());
});

it('elevate() says insufficient after a recent login that was not enough', async () => {
  const { seen } = openPage({
    props: { onSignInRequired: vi.fn() },
    claims: { acr: '1', iat: secondsAgo(60) },
    methods: { registered_methods: [{ method: 'totp', reaches_acr_max: '2' }], total_count: 1 },
  });
  let result: unknown;
  await act(async () => {
    result = await seen.upgrade?.elevate({ acrValues: '2' });
  });
  const bars = { obtained: { acrValues: '1', level: 1 }, required: { acrValues: '2', level: 2 } };
  expect(result).toEqual({ status: 'insufficient', ...bars });
  expect(seen.upgrade?.state).toEqual({ status: 'insufficient', ...bars });
});

it('the hosted sign-in starts also right after a login below the level, because it asks for the level of the challenge', async () => {
  const { network } = openPage({ claims: { acr: '1', iat: secondsAgo(60) } });
  act(() => void fetch('/api/orders'));
  await waitFor(() => expect(network.forwards).toHaveLength(1));
});

it('a person who holds no second factor is told to set one up, and no login starts', async () => {
  const { network, seen } = openPage({
    challenge: { error: 'upgrade_required', acr_values: '2' },
    methods: { registered_methods: [], total_count: 0 },
  });
  act(() => void fetch('/api/orders'));
  await waitFor(() => expect(seen.dialog?.state.kind).toBe('no-factor'));
  expect(network.forwards).toEqual([]);
});

it("the app's onSignInRequired is called once, and elevate() says sign_in_required", async () => {
  const onSignInRequired = vi.fn();
  const { network, seen } = openPage({
    props: { onSignInRequired },
    methods: { registered_methods: [{ method: 'totp', reaches_acr_max: '2' }], total_count: 1 },
  });
  let result: unknown;
  await act(async () => {
    result = await seen.upgrade?.elevate({ acrValues: '2' });
  });
  expect(result).toMatchObject({ status: 'error', kind: 'sign_in_required' });
  expect(onSignInRequired).toHaveBeenCalledOnce();
  expect(network.forwards).toEqual([]);
});
