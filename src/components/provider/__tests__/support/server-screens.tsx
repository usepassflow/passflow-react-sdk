import { act, cleanup, configure, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, Fragment, type ReactNode, StrictMode } from 'react';
import { expect, vi } from 'vitest';
import { appId, authTokens, installLandingEnvironment, installServerKeys, type Network, signedJwt } from './federated-harness';

// Page loads of an app whose settings say where each screen is. Core is the real one: a trip to the server shows as
// the address the browser is sent to.

// A busy machine is slow. What has to happen is waited for, this long at most.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 15_000 });

export const passflowUrl = 'https://auth.example.com';
export const origin = window.location.origin;
export const address = () => location.pathname + location.search + location.hash;

/** Every flow in the app. */
export const allInApp = {
  hosted_login: true,
  base_url: origin,
  sign_in: '/signin',
  sign_up: '/signup',
  forgot_password: '/forgot-password',
  reset_password: '/password/reset',
  invitation: '/invitation',
  push_approval: '/push-approval',
  recovery: '/recovery',
};
export const without = (...keys: Array<keyof typeof allInApp>) =>
  Object.fromEntries(Object.entries(allInApp).filter(([key]) => !keys.includes(key as keyof typeof allInApp)));

type Sdk = typeof import('@/index');
type Settings = Record<string, unknown>;
type PageOptions = {
  /** The server's setting; undefined for an older server. */
  screens?: unknown;
  settings?: Settings;
  /** A failed read of the settings. */
  status?: number;
  props?: (sdk: Sdk) => Partial<ComponentProps<Sdk['PassflowProvider']>>;
  children?: (sdk: Sdk) => ReactNode;
  before?: (network: Network, sdk: Sdk) => void;
  holdSettings?: boolean;
  /** Without StrictMode when false. */
  strict?: boolean;
};

let sdk: Sdk;

/** Renders the page at the address of the browser, with modules that have seen no other page. */
const mount = async ({ props, children, strict = true }: PageOptions) => {
  const { PassflowProvider } = sdk;
  const Mode = strict ? StrictMode : Fragment;
  await act(async () => {
    render(
      <Mode>
        <PassflowProvider appId={appId} url={passflowUrl} {...props?.(sdk)}>
          {children?.(sdk) ?? <p>The app</p>}
        </PassflowProvider>
      </Mode>,
    );
  });
};

const freshModules = async () => {
  vi.resetModules();
  sdk = await import('@/index');
};

export async function openPage(path: string, options: PageOptions = {}) {
  const url = new URL(path, origin);
  const network = installLandingEnvironment({ pathname: url.pathname, search: url.search });
  if (url.hash) history.replaceState(null, '', url.href);
  // The modules read the address as they load, so it has to be there first.
  await freshModules();
  options.before?.(network, sdk);
  await mount(options);
  const data = {
    ...network.settingsData,
    public_client: true,
    ...(options.screens === undefined ? {} : { screens: options.screens }),
    ...options.settings,
  };
  const release = () => network.releaseSettings(options.status ? { error: { id: 'x', message: 'x' } } : data, options.status);
  if (!options.holdSettings) await release();
  return {
    network,
    release,
    /** A new page load in the same tab: the storage stays, everything else is new. */
    async reload(next: string = address(), nextOptions: PageOptions = options) {
      cleanup();
      network.forwards.length = 0;
      history.replaceState(null, '', next);
      await freshModules();
      await mount(nextOptions);
      await act(async () => {});
    },
  };
}

/** Clicks a link and says where the browser goes: undefined for a move inside the page. */
export const follow = async (name: string, network: Network): Promise<string | undefined> => {
  let href: string | undefined;
  const atTheEnd = (event: MouseEvent) => {
    if (!event.defaultPrevented) href = (event.target as Element).closest('a')?.href;
    event.preventDefault();
  };
  window.addEventListener('click', atTheEnd, { once: true });
  const count = network.forwards.length;
  const before = address();
  // A form can be drawn anew just as it is clicked, and the click is lost with the old link.
  for (let link: HTMLElement | undefined; !link?.isConnected && !href && address() === before; ) {
    if (network.forwards.length > count) break;
    link = await screen.findByRole('link', { name });
    await userEvent.click(link);
  }
  window.removeEventListener('click', atTheEnd);
  return href ?? network.forwards[count];
};

/** The starts of a sign-in at the server, as the browser was sent to them. */
export const starts = (network: Network) =>
  network.forwards
    .filter((href) => new URL(href, origin).pathname === '/oidc/authorize')
    .map((href) => Object.fromEntries(new URL(href).searchParams));

/** Waits for a start, also so that no late one lands in the next page load. */
export const startsMade = async (network: Network) => {
  await waitFor(() => expect(starts(network)).not.toEqual([]));
  return starts(network);
};
export const form = () => screen.findByRole('button', { name: 'Sign In' });
export const setupText = 'This service is not set up correctly. Contact its administrator.';
/** What the server adds to an address of the app when a sign-in is open. */
export const request = `?appid=${appId}&parent_challenge_id=parent-1`;
/** A move to another site during a request: the page and exactly these names in its query. */
export const parts = (href: string | undefined) => {
  const url = new URL(href ?? 'none:');
  return { page: url.origin + url.pathname, query: Object.fromEntries(url.searchParams) };
};
export const openQuery = { appid: appId, parent_challenge_id: 'parent-1' };

/** A session from before this page load. */
export const storeSession = (_: Network, { Passflow }: Sdk) => {
  const earlier = new Passflow({ url: passflowUrl, appId, parseQueryParams: false });
  earlier.setTokens(authTokens() as never);
  earlier.dispose();
};

/** Lets the server answer the code of a started sign-in, and gives the query the browser comes back with. */
export const answerOf = (network: Network, started: Record<string, string>) => {
  installServerKeys(network);
  network.endpoints.set('/oidc/token', {
    data: {
      ...authTokens(),
      access_token: signedJwt({ type: 'access', scopes: ['openid', 'email'] }),
      refresh_token: signedJwt({ type: 'refresh' }),
      id_token: signedJwt({ type: 'id_token', email: 'federated@example.com', nonce: started.nonce }),
    },
  });
  return `?${new URLSearchParams({ code: 'server-code', state: started.state ?? '' })}`;
};
/** Time for something that must not happen. What has to happen is waited for with waitFor. */
export const wait = (ms = 50) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
export type Page = Awaited<ReturnType<typeof openPage>>;
