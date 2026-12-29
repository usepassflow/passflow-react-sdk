import type { Passflow } from '@passflow/core';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appId, authTokens, type Network, oidcSlotKey, sendAxiosThroughXhr } from './support/federated-harness';
import {
  allInApp,
  answerOf,
  follow,
  form,
  openPage,
  origin,
  type Page,
  passflowUrl,
  request,
  starts,
  storeSession,
  wait,
  without,
} from './support/server-screens';

// A sign-out that leaves the server's session alone is remembered in the tab, so the next way to the server asks for a
// new sign-in and another app's session does not sign the user straight back in.

type Options = NonNullable<Parameters<typeof openPage>[1]>;
type Children = NonNullable<Options['children']>;
const flagOf = (id: string) => `passflow_signed_out_${id}`;
const flag = () => sessionStorage.getItem(flagOf(appId));
const started = () => starts(page.network);
const maxAges = () => started().map(({ max_age }) => max_age);
let page: Page;
let core: Passflow;
const App = ({ sdk }: { sdk: Parameters<Children>[0] }) => {
  core = sdk.usePassflow();
  return <p>The app</p>;
};
const children: Children = (sdk) => <App sdk={sdk} />;
const open = async (path: string, options: Options = {}) => {
  page = await openPage(path, {
    screens: allInApp,
    children,
    ...options,
    before: (network, sdk) => {
      network.endpoints.set('/user/logout', { data: { status: 'ok' } });
      options.before?.(network, sdk);
    },
  });
  await wait();
};
const openSignedIn = (options: Options = {}) =>
  open('/notes', {
    ...options,
    before: (network, sdk) => {
      storeSession(network, sdk);
      options.before?.(network, sdk);
    },
  });
const reload = async (path: string, options?: Options) => {
  await page.reload(path, options);
  await wait();
};
const signOut = () => act(async () => void (await core.logOut()));
const signIn = async () => {
  await form();
  await userEvent.type(screen.getByLabelText('Email'), 'reader@example.test');
  await userEvent.type(screen.getByLabelText('Password'), 'Str0ngPassword!724');
  await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
};
/** The session of a password in the app, with no request: the address made the form show at once. */
const signInDirectly = async () => {
  await open('/signin?challenge_id=c', { settings: { pkce_enabled: false } });
  page.network.endpoints.set('/auth/login', { data: authTokens() });
  await signIn();
  await screen.findByText('The app');
};
const comeFromTheServer = async () => {
  await reload(`/${answerOf(page.network, started()[0]!)}`);
  await screen.findByText('The app');
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  page.network.restore();
});

describe('after a sign-out of a session from the form alone', () => {
  it('a new page load asks the server for a new sign-in', async () => {
    await signInDirectly();
    await signOut();
    await form();
    expect(page.network.forwards).toEqual([]);
    expect(flag()).not.toBeNull();
    await reload('/signin');
    expect(maxAges()).toEqual(['0']);
    expect(screen.queryByText('The app')).toBeNull();
  });

  it.each([
    ['/signup', 'create'],
    ['/notes', undefined],
  ])('so does a new page load at %s', async (path, prompt) => {
    await openSignedIn();
    await signOut();
    await reload(path);
    expect(maxAges()).toEqual(['0']);
    expect(started()[0]?.prompt).toBe(prompt);
  });

  it('another app in the tab is asked nothing', async () => {
    await openSignedIn();
    await signOut();
    await reload('/signin', { children, props: () => ({ appId: 'other-app' }) });
    expect(started()).toEqual([expect.objectContaining({ client_id: 'other-app' })]);
    expect(maxAges()).toEqual([undefined]);
    // The start of the other app got no answer, which would stop this one.
    sessionStorage.removeItem(oidcSlotKey);
    await reload('/signin');
    expect(started()).toEqual([expect.objectContaining({ client_id: appId, max_age: '0' })]);
  });

  it('nothing about the user is kept', async () => {
    await openSignedIn();
    await signOut();
    const first = flag();
    page.network.restore();
    await signInDirectly();
    await signOut();
    expect(first).not.toBeNull();
    expect(flag()).toBe(first);
  });
});

describe('a finished sign-in forgets it', () => {
  it('at the form of the app', async () => {
    await signInDirectly();
    await signOut();
    expect(flag()).not.toBeNull();
    await signIn();
    await screen.findByText('The app');
    expect(flag()).toBeNull();
  });

  it('from the server, and not before', async () => {
    await openSignedIn();
    await signOut();
    await reload('/signin');
    expect(flag()).not.toBeNull();
    await comeFromTheServer();
    expect(flag()).toBeNull();
  });
});

describe('it is not remembered', () => {
  const nothingKept = async () => {
    expect(flag()).toBeNull();
    await reload('/signin');
    expect(started()).toHaveLength(1);
    expect(maxAges()).toEqual([undefined]);
  };

  it('when the sign-out goes to the server, after a session from there', async () => {
    await open('/notes');
    await comeFromTheServer();
    await signOut();
    expect(page.network.forwards.map((href) => new URL(href).pathname)).toEqual(['/oidc/end_session']);
    await nothingKept();
  });

  it('when the sign-out goes to the server, after a password for a request', async () => {
    await open('/notes', { settings: { pkce_enabled: false }, before: sendAxiosThroughXhr });
    const answer = `/${answerOf(page.network, started()[0]!)}`;
    page.network.endpoints.set('/auth/login', { data: { redirect_url: origin + answer } });
    await reload(`/signin${request}`);
    await signIn();
    await waitFor(() => expect(page.network.forwards).toEqual([origin + answer]));
    await reload(answer);
    await screen.findByText('The app');
    await signOut();
    expect(page.network.forwards.map((href) => new URL(href).pathname)).toEqual(['/oidc/end_session']);
    await nothingKept();
  });

  it.each(['error.auth.refresh', 'error.token.revoked'])(
    'when the server ends the session: %s',
    async (id) => {
      const refuse = ({ endpoints }: Network) =>
        endpoints.set('/auth/refresh', { status: 401, data: { error: { id, message: 'over', status: 401 } } });
      await openSignedIn({ before: refuse });
      // Core waits between the tries.
      for (const _ of [1, 2, 3]) await act(async () => void (await core.refreshToken().catch(() => undefined)));
      await form();
      await nothingKept();
    },
    15_000,
  );

  it('when another tab signs out', async () => {
    let other: Passflow | undefined;
    await openSignedIn({
      before: (_, { Passflow }) => {
        other = new Passflow({ url: passflowUrl, appId, parseQueryParams: false });
      },
    });
    const before = { ...localStorage };
    await act(async () => {
      await other?.logOut();
      for (const [key, oldValue] of Object.entries(before)) {
        if (localStorage.getItem(key) === oldValue) continue;
        const newValue = localStorage.getItem(key);
        window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }));
      }
    });
    // Core waits a moment before it believes that the shared storage is empty.
    await screen.findByRole('button', { name: 'Sign In' }, { timeout: 5000 });
    other?.dispose();
    await nothingKept();
  }, 15_000);
});

describe('with a storage that throws', () => {
  type Method = 'getItem' | 'setItem' | 'removeItem';
  const block = (method: Method, isBlocked: (key: string) => boolean) => {
    const real = Storage.prototype[method] as (...args: string[]) => string | null;
    return vi.spyOn(Storage.prototype, method).mockImplementation(function (this: Storage, ...args: string[]) {
      if (this === sessionStorage && isBlocked(args[0] ?? '')) throw new Error('blocked');
      return real.apply(this, args);
    } as never);
  };

  it('the sign-out ends at the form, and the next way there is as without it', async () => {
    await openSignedIn();
    const blocked = block('setItem', () => true);
    await signOut();
    await form();
    blocked.mockRestore();
    expect(flag()).toBeNull();
    await reload('/signin');
    expect(maxAges()).toEqual([undefined]);
  });

  it('a sign-out that cannot be read back is as none', async () => {
    await openSignedIn();
    await signOut();
    block('getItem', (key) => key === flagOf(appId));
    await reload('/signin');
    expect(maxAges()).toEqual([undefined]);
  });

  it('a sign-in still ends in the app when it cannot be forgotten', async () => {
    await signInDirectly();
    await signOut();
    block('removeItem', (key) => key === flagOf(appId));
    await signIn();
    expect(await screen.findByText('The app')).toBeInTheDocument();
  });

  it('that blocks everything, the form shows', async () => {
    await openSignedIn();
    await signOut();
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) block(method, () => true);
    await reload('/signin');
    await form();
    expect(page.network.forwards).toEqual([]);
  });
});

describe('the way to a hosted sign-in never asks for it', () => {
  const remembered = (): void => sessionStorage.setItem(flagOf(appId), '1');
  const hosted: Array<[string, Options]> = [
    ['with a hosted sign-in', { screens: { hosted_login: true } }],
    ['with an older server', { screens: undefined }],
    ["with the app's own list", { screens: allInApp, props: () => ({ screens: { signIn: 'redirect', signUp: 'redirect' } }) }],
  ];

  it.each(hosted)('%s, by itself and by the button', async (_, options) => {
    await openSignedIn(options);
    await signOut();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(maxAges()).toEqual([undefined]);
    sessionStorage.removeItem(oidcSlotKey);
    remembered();
    for (const path of ['/notes', '/signin', '/signup']) {
      sessionStorage.removeItem(oidcSlotKey);
      await reload(path);
      expect(maxAges()).toEqual([undefined]);
    }
  });

  it('nor the way to a hosted sign-up from the form of the app', async () => {
    await openSignedIn({ screens: without('sign_up') });
    await signOut();
    await form();
    await follow('Sign Up', page.network);
    await waitFor(() => expect(started()).toHaveLength(1));
    expect(started()[0]).toMatchObject({ prompt: 'create' });
    expect(maxAges()).toEqual([undefined]);
  });
});
