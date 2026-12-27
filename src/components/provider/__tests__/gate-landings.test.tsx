import { Passflow } from '@passflow/core';
import { act, render, screen, waitFor } from '@testing-library/react';
import { type ComponentProps, StrictMode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassflowProvider } from '../passflow-provider';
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

const open = (search: string, props: Partial<ComponentProps<typeof PassflowProvider>> = {}) => {
  network = installLandingEnvironment({ pathname: '/', search });
  return () =>
    render(
      <StrictMode>
        <PassflowProvider appId={appId} url='https://auth.example.com' {...props}>
          <App />
        </PassflowProvider>
      </StrictMode>,
    );
};
const remember = (page: string) => sessionStorage.setItem(askedPage, page);
const checking = () => screen.queryByTestId('sign-in-checking');

beforeEach(() => {
  mountedAt = new Set();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => network.restore());

const expectAppOnceAt = async (page: string) => {
  await screen.findByText('The app');
  expect([...mountedAt]).toEqual([page]);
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
    mount();
    await network.releaseSettings();
    await waitFor(() => expect(location.pathname).toBe('/two-factor-verify'));
    await waitFor(() => expect(checking()).toBeNull());
    expect(sessionStorage.getItem(askedPage)).toBe('/notes');
  });

  it('of somebody else leaves the signed-in user in the app', async () => {
    const mount = open(factor);
    const earlier = new Passflow({ url: 'https://auth.example.com', appId, parseQueryParams: false });
    earlier.setTokens(authTokens() as never);
    earlier.dispose();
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
