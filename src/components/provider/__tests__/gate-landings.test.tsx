import { Passflow, type PassflowConfig, PassflowEvent } from '@passflow/core';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, Fragment, StrictMode, useEffect, version } from 'react';
import { createBrowserRouter, RouterProvider, useLoaderData, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginButton } from '@/components/login-button';
import { useAppSettings, usePassflow } from '@/hooks';
import { urlCarriesOwnReturn } from '@/utils/second-factor';
import { PassflowProvider } from '../passflow-provider';
import { passflowScreens } from '../screens';
import {
  appId,
  authTokens,
  factorAnswer,
  installLandingEnvironment,
  installServerKeys,
  jwt,
  type Network,
  signedJwt,
  writeOidcSlot,
  writeSlot,
} from './support/federated-harness';

// A page that loads as the return of a sign-in: nothing but the checking screen shows until the sign-in has ended and
// the page has moved, and then the app mounts once.

const askedPage = 'passflow_return_to';
const address = () => location.pathname + location.search + location.hash;
let network: Network;
/** The addresses the app mounted on. StrictMode mounts twice at one address. */
let mountedAt: Set<string>;

const App = () => {
  useEffect(() => {
    mountedAt.add(address());
  }, []);
  return <p>The app</p>;
};

const open = (search: string, props: Partial<ComponentProps<typeof PassflowProvider>> = {}, pathname = '/') => {
  network = installLandingEnvironment({ pathname, search });
  return (Mode: typeof StrictMode = StrictMode) =>
    render(
      <Mode>
        <PassflowProvider appId={appId} url='https://auth.example.com' screens={passflowScreens} {...props}>
          {props.children ?? <App />}
        </PassflowProvider>
      </Mode>,
    );
};
const remember = (page: string) => sessionStorage.setItem(askedPage, page);
/** A session from before this page load. */
const storeSession = (tokenExchange?: PassflowConfig['tokenExchange']) => {
  const earlier = new Passflow({ url: 'https://auth.example.com', appId, parseQueryParams: false, tokenExchange });
  earlier.setTokens(authTokens() as never);
  earlier.dispose();
};
const checking = () => screen.queryByTestId('sign-in-checking');

beforeEach(() => {
  mountedAt = new Set();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => network.restore());

const expectAppOnceAt = async (page: string) => {
  await screen.findByText('The app');
  // React 18 runs the effect that notes the address after the app shows.
  await waitFor(() => expect([...mountedAt]).toEqual([page]));
  expect(address()).toBe(page);
  expect(checking()).toBeNull();
  expect(network.forwards).toEqual([]);
  expect(sessionStorage.getItem(askedPage)).toBeNull();
};

describe('a social sign-in', () => {
  it('ends on the asked page, with its fragment and no page load', async () => {
    const mount = open('?code=landing-code&user_state=state');
    writeSlot();
    remember('/notes?id=7#a');
    mount();
    await network.releaseSettings();
    expect(checking()).not.toBeNull();
    expect(mountedAt.size).toBe(0);
    await network.releaseExchange();
    await expectAppOnceAt('/notes?id=7#a');
  });

  it('that failed keeps the asked page and shows why at the sign-in', async () => {
    const mount = open('?code=landing-code&user_state=state');
    writeSlot();
    remember('/notes');
    mount();
    await network.releaseSettings();
    await network.releaseExchange({ error: { id: 'x', message: 'x', status: 400 } }, 400);
    await waitFor(() => expect(address()).toBe('/signin'));
    expect(checking()).toBeNull();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(sessionStorage.getItem(askedPage)).toBe('/notes');
    expect(mountedAt.size).toBe(0);
  });

  it('that owes a second factor opens its screen and keeps the asked page', async () => {
    const mount = open('?code=landing-code&user_state=state', { pathPrefix: '/auth' });
    writeSlot();
    remember('/notes');
    mount();
    await network.releaseSettings();
    await network.releaseExchange(factorAnswer());
    await waitFor(() => expect(location.pathname).toBe('/auth/two-factor-verify'));
    await waitFor(() => expect(checking()).toBeNull());
    expect(sessionStorage.getItem(askedPage)).toBe('/notes');
    expect(mountedAt.size).toBe(0);
  });
});

describe('a hosted sign-in', () => {
  it('ends on the asked page', async () => {
    const mount = open('?code=landing-code&state=landing-state');
    writeOidcSlot({ state: 'landing-state' });
    remember('/notes#a');
    network.endpoints.set('/oidc/token', { data: authTokens() });
    mount();
    await network.releaseSettings();
    await expectAppOnceAt('/notes#a');
  });

  it.each(['?code=landing-code&state=landing-state', '?error=access_denied&state=landing-state'])(
    '%s that failed says so and keeps the asked page',
    async (search) => {
      const mount = open(search);
      writeOidcSlot({ state: 'landing-state' });
      remember('/notes');
      network.endpoints.set('/oidc/token', { data: { error: 'invalid_grant' }, status: 400 });
      mount();
      await network.releaseSettings();
      expect(await screen.findByTestId('sign-in-return-failed')).toBeInTheDocument();
      expect(sessionStorage.getItem(askedPage)).toBe('/notes');
      expect(mountedAt.size).toBe(0);
    },
  );
});

describe('tokens in the address', () => {
  it('that are accepted end on the asked page', async () => {
    const tokens = {
      access_token: signedJwt({ type: 'access', scopes: ['openid'] }),
      refresh_token: signedJwt({ type: 'refresh' }),
      id_token: signedJwt({ type: 'id_token', email: 'federated@example.com' }),
    };
    const mount = open(`#${new URLSearchParams(tokens)}`);
    installServerKeys(network);
    remember('/notes#a');
    mount();
    // Core takes them only for an app in Simple mode.
    await network.releaseSettings({ ...network.settingsData, pkce_enabled: false });
    await expectAppOnceAt('/notes#a');
  });

  it('that are refused show the sign-in', async () => {
    const mount = open('#access_token=not-a-token');
    remember('/notes');
    mount();
    await network.releaseSettings();
    await waitFor(() => expect(location.pathname).toBe('/signin'));
    expect(await screen.findByRole('button', { name: 'Sign In' })).toBeInTheDocument();
    expect(sessionStorage.getItem(askedPage)).toBe('/notes');
  });
});

describe('#tfa_token=', () => {
  const factor = `#tfa_token=${jwt({ type: 'tfa', challenge_id: 'c' })}`;

  it('opens the second factor', async () => {
    const mount = open(factor);
    remember('/notes');
    // React 18's StrictMode (development only) renders a new provider twice from nothing; core took the token the first time.
    mount(version.startsWith('18.') ? Fragment : StrictMode);
    await network.releaseSettings();
    await waitFor(() => expect(location.pathname).toBe('/two-factor-verify'));
    await waitFor(() => expect(checking()).toBeNull());
    expect(sessionStorage.getItem(askedPage)).toBe('/notes');
  });

  it.each<[string, Partial<ComponentProps<typeof PassflowProvider>>, string]>([
    ['twoFactorVerifyPath, with no screens in the list', { screens: {}, twoFactorVerifyPath: '/auth/verify' }, '/auth/verify'],
    [
      'twoFactorVerifyPath, with only the sign-in approvals in the list',
      { screens: { pushApproval: passflowScreens.pushApproval }, twoFactorVerifyPath: '/auth/verify' },
      '/auth/verify',
    ],
    ['the screen under the prefix', { pathPrefix: '/auth' }, '/auth/two-factor-verify'],
  ])('of an app with public pages goes to %s', async (_, props, page) => {
    const mount = open(factor, { signInRequired: false, ...props });
    mount(Fragment);
    await network.releaseSettings();
    await waitFor(() => expect(location.pathname).toBe(page));
  });

  it('of somebody else leaves the signed-in user in the app', async () => {
    const mount = open(factor);
    storeSession();
    mount();
    await screen.findByText('The app');
    expect(location.pathname).toBe('/');
  });

  it('that cannot be read shows the sign-in', async () => {
    const mount = open('#tfa_token=not-a-token');
    mount();
    await network.releaseSettings();
    await waitFor(() => expect(location.pathname).toBe('/signin'));
    expect(await screen.findByRole('button', { name: 'Sign In' })).toBeInTheDocument();
  });
});

it('a code settles only once the app id is known, and the landing is still taken', async () => {
  const mount = open('?code=landing-code&user_state=state', { appId: undefined });
  writeSlot();
  remember('/notes');
  network.endpoints.set('/settings', { data: { login_app: { app_id: appId } } });
  mount();
  await network.releaseSettings();
  await network.releaseExchange();
  await expectAppOnceAt('/notes');
});

it('a code with no app id to be found ends on an error, not on the checking screen', async () => {
  const mount = open('?code=landing-code&user_state=state', { appId: undefined });
  network.endpoints.set('/settings', { data: {}, status: 500 });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  mount();
  await act(async () => {});
  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  expect(checking()).toBeNull();
});

describe('a hosted sign-in that ends on the home page', () => {
  let core: Passflow;
  const Page = () => {
    core = usePassflow();
    return (
      <p>
        data: {String(useLoaderData())} at [{useLocation().search}]
      </p>
    );
  };
  /** An app whose router is made outside React, so it read the return address and ran its loader signed out. */
  const landAtHome = async () => {
    network = installLandingEnvironment({ pathname: '/', search: '?code=landing-code&state=landing-state' });
    writeOidcSlot({ state: 'landing-state' });
    network.endpoints.set('/oidc/token', { data: authTokens() });
    const loader = async () => (localStorage.getItem('access') ? 'loaded' : 'refused');
    const router = createBrowserRouter([{ path: '/', loader, element: <Page /> }]);
    await waitFor(() => expect(router.state.initialized).toBe(true));
    render(
      <PassflowProvider appId={appId} url='https://auth.example.com'>
        <RouterProvider router={router} />
      </PassflowProvider>,
    );
    await network.releaseSettings();
    await screen.findByText(/data:/);
  };

  it('makes a router made outside React load its page again', async () => {
    await landAtHome();
    await waitFor(() => expect(screen.getByText(/data:/)).toHaveTextContent('data: loaded at []'));
  });

  it('does not make a later page there count as the return', async () => {
    await landAtHome();
    await act(async () => {
      history.pushState(null, '', '/?project=5');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await act(async () => {
      localStorage.clear();
      const { tokenCacheService, subscribeStore } = core as unknown as {
        tokenCacheService: { setTokensCache: (tokens: undefined) => void };
        subscribeStore: { notify: (event: PassflowEvent, payload: unknown) => void };
      };
      tokenCacheService.setTokensCache(undefined);
      subscribeStore.notify(PassflowEvent.SessionExpired, { reason: 'refresh_failed', origin: 'this-tab' });
    });
    await screen.findByTestId('hosted-sign-in-signed-out');
    expect(sessionStorage.getItem(askedPage)).toBe('/?project=5');
  });
});

it('of two providers that ask for a sign-in on one page, only the first moves the address', async () => {
  network = installLandingEnvironment({ pathname: '/notes' });
  const moves = vi.spyOn(history, 'replaceState');
  const providers = ['/one', '/two'].map((pathPrefix) => (
    <PassflowProvider
      key={pathPrefix}
      appId={appId}
      url='https://auth.example.com'
      screens={passflowScreens}
      pathPrefix={pathPrefix}
    >
      <App />
    </PassflowProvider>
  ));
  const view = render(<StrictMode>{providers}</StrictMode>);
  await network.releaseSettings();
  await waitFor(() => expect(location.pathname).toBe('/one/signin'));
  expect(moves).toHaveBeenCalledTimes(1);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('signInRequired'));

  // Another one that takes the place of both is the only one again.
  vi.mocked(console.error).mockClear();
  view.rerender(
    <StrictMode>
      <PassflowProvider key='next' appId={appId} url='https://auth.example.com' screens={passflowScreens} pathPrefix='/next'>
        <App />
      </PassflowProvider>
    </StrictMode>,
  );
  await waitFor(() => expect(location.pathname).toBe('/next/signin'));
  expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('signInRequired'));
});

describe("an app's own code in the address", () => {
  const withScopes = () => {
    const scopes = ['openid', 'reports'];
    return { ...network.settingsData, defaults: { redirect: '/', scopes }, login_app_settings: { scopes } };
  };

  it.each(['', '?code=X&state=Y', '?code=X&user_state=Y', '?error=denied&state=Y'])(
    'with [%s] the app of a signed-in user mounts once, also when the settings replace the instance',
    async (search) => {
      const counts = { mounts: 0, unmounts: 0 };
      const ReadsSettings = () => {
        useAppSettings();
        useEffect(() => {
          counts.mounts += 1;
          return () => {
            counts.unmounts += 1;
          };
        }, []);
        return <p>The app</p>;
      };
      network = installLandingEnvironment({ pathname: '/integrations', search });
      storeSession();
      render(
        <PassflowProvider appId={appId} url='https://auth.example.com'>
          <ReadsSettings />
        </PassflowProvider>,
      );
      await screen.findByText('The app');
      await network.releaseSettings(withScopes());
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(counts).toEqual({ mounts: 1, unmounts: 0 });
    },
  );

  it.each(['/integrations', '/'])('at %s sends a signed-out visitor to the hosted page and is remembered', async (path) => {
    const start = vi.spyOn(Passflow.prototype, 'authRedirect').mockReturnValue(new Promise(() => undefined));
    open('?code=X&state=Y', { screens: undefined }, path)();
    await network.releaseSettings();
    expect(await screen.findByTestId('hosted-sign-in-starting')).toBeInTheDocument();
    expect(start).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(askedPage)).toBe(`${path}?code=X&state=Y`);
  });
});

describe('a login at the hosted login page', () => {
  type Props = Partial<ComponentProps<typeof PassflowProvider>>;
  const ordersUrl = 'https://api.example.test/orders';
  const stepUp: Props = {
    screens: undefined,
    pathPrefix: '/app',
    redirectUrl: '/app/',
    backend: 'https://api.example.test',
    upgrade: { interceptFetch: true },
  };
  const noGate: Props = { signInRequired: false };
  const tokenExchange = { enabled: true, statusUrl: '/bff/status' };
  /** Lets core build the address, and gives the max_age in it. */
  const startedMaxAge = async () => {
    await waitFor(() => expect(network.forwards).toHaveLength(1));
    const url = new URL(network.forwards[0]!);
    expect(url.pathname).toBe('/oidc/authorize');
    return url.searchParams.get('max_age');
  };
  const openSignedIn = async (props: Props) => {
    const start = vi.spyOn(Passflow.prototype, 'authRedirect');
    const mount = open('?tab=1', { ...stepUp, ...props }, '/app/reports');
    storeSession(props.tokenExchange);
    network.endpoints.set('/bff/status', { data: { authenticated: true, sub: 'federated-test-user' } });
    mount();
    await network.releaseSettings({ ...network.settingsData, public_client: true });
    await screen.findByText('The app');
    return start;
  };

  it.each<[string, Props, string]>([
    ['with the sign-in gate', {}, '/app/'],
    ['without the gate', noGate, '/'],
    ['with the gate and token exchange', { tokenExchange }, '/app/'],
    ['without the gate, with token exchange', { ...noGate, tokenExchange }, '/'],
  ])('a step-up that needs a new login asks the hosted login page for one, %s', async (_, props, returnTo) => {
    const start = await openSignedIn(props);
    network.endpoints.set('/orders', {
      status: 403,
      data: { error: 'upgrade_required', available_factors: [], sign_in_required: true },
    });
    await act(async () => void (await fetch(ordersUrl)));
    expect(await startedMaxAge()).toBe('0');
    expect(start.mock.calls).toEqual([[{ redirectUrl: location.origin + returnTo, maxAge: 0 }]]);
    expect(sessionStorage.getItem(askedPage)).toBe('/app/reports?tab=1');
  });

  it.each<[string, Props]>([
    ['with the sign-in gate', {}],
    ['without the gate', noGate],
  ])('"Sign in again" after a step-up that was not enough asks for a new login, %s', async (_, props) => {
    await openSignedIn(props);
    let level = 2;
    network.endpoints.set('/orders', () => ({
      status: 403,
      data: { error: 'upgrade_required', acr_values: String(level++), available_factors: ['totp'], totp_digits: 6 },
    }));
    network.endpoints.set('/auth/refresh', {
      data: { ...authTokens(), access_token: jwt({ type: 'access', scopes: ['openid', 'email'], acr: '2' }) },
    });
    act(() => void fetch(ordersUrl));
    await userEvent.type(await screen.findByTestId('upgrade-dialog-code'), '123456');
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));
    expect(await startedMaxAge()).toBe('0');
  });

  it.each<[string, Props]>([
    ['with no list of screens', { screens: undefined }],
    ['with an empty list of screens', { screens: {} }],
  ])('a click on LoginButton asks for no new login, %s', async (_, props) => {
    const start = vi.spyOn(Passflow.prototype, 'authRedirect');
    open('', { ...noGate, ...props, children: <LoginButton /> }, '/notes')();
    await network.releaseSettings({ ...network.settingsData, public_client: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await startedMaxAge()).toBeNull();
    expect(start.mock.calls).toEqual([[{ redirectUrl: `${location.origin}/` }]]);
  });
});

describe('a hosted sign-in that this tab started and never got an answer to', () => {
  // Such as a server that redirects the return address and drops its query, or a user who came back with Back.
  it('waits for the button, and one click starts the next', async () => {
    const start = vi.spyOn(Passflow.prototype, 'authRedirect').mockReturnValue(new Promise(() => undefined));
    const mount = open('', { screens: undefined, redirectUrl: '/app' }, '/app/');
    writeOidcSlot({ state: 'landing-state' });
    mount();
    await network.releaseSettings();
    expect(await screen.findByTestId('hosted-sign-in-signed-out')).toBeInTheDocument();
    expect(start).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(start).toHaveBeenCalledTimes(1);
  });
});

it('a failed return that the browser restores after the next start still says so', async () => {
  vi.spyOn(Passflow.prototype, 'authRedirect').mockReturnValue(new Promise(() => undefined));
  const mount = open('?error=access_denied&state=landing-state', { screens: undefined });
  writeOidcSlot({ state: 'landing-state' });
  mount();
  await network.releaseSettings();
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));
  expect(screen.getByTestId('hosted-sign-in-starting')).toBeInTheDocument();
  act(() => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  });
  expect(screen.getByTestId('sign-in-return-failed')).toBeInTheDocument();
});

describe('the return of a sign-in that core started is known by what core stored', () => {
  const start = async (go: (core: Passflow) => unknown) => {
    network = installLandingEnvironment({ pathname: '/', search: '' });
    const core = new Passflow({ url: 'https://auth.example.com', appId, parseQueryParams: false });
    void go(core);
    await network.releaseSettings({ ...network.settingsData, pkce_enabled: true, public_client: true });
    await waitFor(() => expect(network.forwards).toHaveLength(1));
    core.dispose();
  };

  it('hosted', async () => {
    await start((core) => core.authRedirect({ redirectUrl: `${location.origin}/` }));
    history.replaceState(null, '', '/?code=X&state=Y');
    expect(urlCarriesOwnReturn()).toBe(true);
  });

  it('social', async () => {
    await start((core) =>
      core.federatedAuthWithRedirect({ provider: 'google', redirect_url: `${location.origin}/` } as Parameters<
        Passflow['federatedAuthWithRedirect']
      >[0]),
    );
    history.replaceState(null, '', '/?code=X&user_state=Y');
    expect(urlCarriesOwnReturn()).toBe(true);
  });
});
