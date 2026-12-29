import { type Passflow, PassflowEvent, WebAdapter } from '@passflow/core';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appId, authTokens, factorAnswer, type Network, oidcSlotKey, sendAxiosThroughXhr } from './support/federated-harness';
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
  startsMade,
  storeSession,
  wait,
  without,
} from './support/server-screens';

// Every sign-out by the user is remembered in the tab until a sign-in is finished. The next way to the server asks for a
// new sign-in.

type Options = NonNullable<Parameters<typeof openPage>[1]>;
type Children = NonNullable<Options['children']>;
const flagOf = (id: string) => `passflow_signed_out_${id}`;
const flag = () => sessionStorage.getItem(flagOf(appId));
const started = () => starts(page.network);
/** The max_age of every start of this page load, once there is one. */
const maxAges = async () => {
  await startsMade(page.network);
  await wait();
  return started().map(({ max_age }) => max_age);
};
let page: Page;
let core: Passflow;
const App = ({ sdk }: { sdk: Parameters<Children>[0] }) => {
  core = sdk.usePassflow();
  return <p>The app</p>;
};
const children: Children = (sdk) => <App sdk={sdk} />;
let sdk: Parameters<Children>[0];
/** An app with buttons to the hosted sign-in, one of them with a maxAge of its own. */
const withButtons: Children = (fresh) => {
  sdk = fresh;
  return (
    <>
      <App sdk={fresh} />
      <fresh.LoginButton signInLabel='Start plain' />
      <fresh.LoginButton signInLabel='Start 600' authRedirectOptions={{ maxAge: 600 }} />
    </>
  );
};
/** Part of an app that starts a new sign-in by itself as soon as the user is signed out. */
const StartsAtSignOut = ({ sdk }: { sdk: Parameters<Children>[0] }) => {
  const passflow = sdk.usePassflow();
  useEffect(() => {
    const subscriber = { onAuthChange: () => void sdk.startHostedSignIn(passflow) };
    passflow.subscribe(subscriber, [PassflowEvent.SignOut]);
    return () => passflow.unsubscribe(subscriber);
  }, [passflow, sdk]);
  return null;
};
/** Tells this tab what another one has changed in the shared storage. */
const tellStorageChanges = (before: Record<string, string>) => {
  for (const key of new Set([...Object.keys(before), ...Object.keys(localStorage)])) {
    const oldValue = before[key] ?? null;
    const newValue = localStorage.getItem(key);
    if (newValue === oldValue) continue;
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }));
  }
};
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
};
const openSignedIn = (options: Options = {}) =>
  open('/notes', {
    ...options,
    before: (network, sdk) => {
      storeSession(network, sdk);
      options.before?.(network, sdk);
    },
  }).then(() => screen.findByText('The app'));
const reload = (path: string, options?: Options) => page.reload(path, options);
const signOut = () => act(async () => void (await core.logOut()));
const signIn = async () => {
  await form();
  await userEvent.type(screen.getByLabelText('Email'), 'reader@example.test');
  await userEvent.type(screen.getByLabelText('Password'), 'Str0ngPassword!724');
  await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
};
/** The session of a password in the app, with no request: the address made the form show at once. */
const signInDirectly = async (before?: Options['before']) => {
  await open('/signin?challenge_id=c', { settings: { pkce_enabled: false }, before });
  page.network.endpoints.set('/auth/login', { data: authTokens() });
  await signIn();
  await screen.findByText('The app');
};
const comeFromTheServer = async () => {
  await reload(`/${answerOf(page.network, (await startsMade(page.network))[0]!)}`);
  await screen.findByText('The app');
};
/** The whole way of a password for a request: to the server, back to the form, and the answer to the app. */
const signInForRequest = async () => {
  await open('/notes', { settings: { pkce_enabled: false }, before: sendAxiosThroughXhr });
  const answer = `/${answerOf(page.network, (await startsMade(page.network))[0]!)}`;
  page.network.endpoints.set('/auth/login', { data: { redirect_url: origin + answer } });
  await reload(`/signin${request}`);
  await signIn();
  await waitFor(() => expect(page.network.forwards).toEqual([origin + answer]));
  await reload(answer);
  await screen.findByText('The app');
};
const leftForTheServer = () =>
  waitFor(() => expect(page.network.forwards.map((href) => new URL(href).pathname)).toEqual(['/oidc/end_session']));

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
    expect(await maxAges()).toEqual(['0']);
    expect(screen.queryByText('The app')).toBeNull();
  });

  it.each([
    ['/signup', 'create'],
    ['/notes', undefined],
  ])('so does a new page load at %s', async (path, prompt) => {
    await openSignedIn();
    await signOut();
    await reload(path);
    expect(await maxAges()).toEqual(['0']);
    expect(started()[0]?.prompt).toBe(prompt);
  });

  it('the mark belongs to one app ID', async () => {
    await openSignedIn();
    await signOut();
    await reload('/signin', { children, props: () => ({ appId: 'other-app' }) });
    expect(await maxAges()).toEqual([undefined]);
    expect(started()).toEqual([expect.objectContaining({ client_id: 'other-app' })]);
    // The start of the other app got no answer, which would stop this one.
    sessionStorage.removeItem(oidcSlotKey);
    await reload('/signin');
    expect(await maxAges()).toEqual(['0']);
    expect(started()).toEqual([expect.objectContaining({ client_id: appId })]);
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

describe('after a sign-out that leaves for the server', () => {
  const come: Array<[string, () => Promise<void>]> = [
    [
      'a session from the server',
      async () => {
        await open('/notes');
        await comeFromTheServer();
      },
    ],
    ['a password for a request', signInForRequest],
  ];

  it.each(come)('%s: the page goes to the sign-in instead, which asks for a new one', async (_, signedIn) => {
    await signedIn();
    expect(flag()).toBeNull();
    await signOut();
    await leftForTheServer();
    expect(flag()).not.toBeNull();
    // The visit to the server's sign-out gets no answer in this test.
    await reload('/signin');
    expect(await maxAges()).toEqual(['0']);
    expect(screen.queryByText('The app')).toBeNull();
  });
});

it('a sign-out in an app with a platform of its own is remembered too', async () => {
  const platform = new WebAdapter();
  await openSignedIn({ props: () => ({ platform }) });
  await screen.findByText('The app');
  await signOut();
  expect(flag()).not.toBeNull();
  await reload('/signin');
  expect(await maxAges()).toEqual(['0']);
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
    await startsMade(page.network);
    expect(flag()).not.toBeNull();
    await comeFromTheServer();
    expect(flag()).toBeNull();
  });

  it('not when it is in another tab', async () => {
    let other: Passflow | undefined;
    await signInDirectly((_, { Passflow }) => {
      other = new Passflow({ url: passflowUrl, appId, parseQueryParams: false });
    });
    await signOut();
    await form();
    const before = { ...localStorage };
    await act(async () => {
      other?.setTokens(authTokens() as never);
      tellStorageChanges(before);
    });
    expect(other?.isAuthenticated()).toBe(true);
    other?.dispose();
    await wait();
    expect(flag()).not.toBeNull();
    // A new page load takes the session of the other tab.
    await reload('/signin');
    await screen.findByText('The app');
    await wait();
    expect(flag()).not.toBeNull();
  });

  it('also after a sign-out that left for the server', async () => {
    await open('/notes');
    await comeFromTheServer();
    await signOut();
    await leftForTheServer();
    await reload('/signin');
    await comeFromTheServer();
    expect(flag()).toBeNull();
  });
});

describe('a step that only sends the browser on does not forget it', () => {
  const submit = async (button: string) => {
    await screen.findByRole('button', { name: button });
    await userEvent.type(screen.getByLabelText('Email'), 'reader@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'Str0ngPassword!724');
    await userEvent.click(screen.getByRole('button', { name: button }));
  };
  const steps: Array<[string, string, (endpoints: Network['endpoints'], reply: { data: unknown }) => Promise<void>]> = [
    [
      'a password',
      '/signin',
      async (endpoints, reply) => {
        endpoints.set('/auth/login', reply);
        await submit('Sign In');
      },
    ],
    [
      'a sign-up',
      '/signup',
      async (endpoints, reply) => {
        endpoints.set('/auth/register', reply);
        await submit('Sign Up');
      },
    ],
    [
      'a second factor',
      '/signin',
      async (endpoints, reply) => {
        endpoints.set('/auth/login', { data: factorAnswer() });
        endpoints.set('/auth/2fa/enrollment', { data: { enrollment: 'verify', totp_digits: 6 } });
        const challenge = {
          challenge_id: 'federated-factor',
          method: 'totp',
          suggested_method: 'totp',
          totp_digits: 6,
          alternative_methods: [],
          expires_at: new Date(Date.now() + 300_000).toISOString(),
        };
        endpoints.set('/v2/auth/2fa/challenge', { data: challenge });
        for (const path of ['/auth/2fa/verify', '/v2/auth/2fa/verify']) endpoints.set(path, reply);
        await submit('Sign In');
        fireEvent.change(await screen.findByLabelText('Verification code'), { target: { value: '123456' } });
      },
    ],
  ];

  it.each(steps)('%s for a request', async (_, path, finish) => {
    await openSignedIn({ settings: { pkce_enabled: false }, before: sendAxiosThroughXhr });
    await signOut();
    await reload(path);
    const answer = `/${answerOf(page.network, (await startsMade(page.network))[0]!)}`;
    await reload(path + request);
    await finish(page.network.endpoints, { data: { redirect_url: origin + answer } });
    await waitFor(() => expect(page.network.forwards).toEqual([origin + answer]));
    await wait();
    expect(flag()).not.toBeNull();
    await reload(answer);
    await screen.findByText('The app');
    expect(flag()).toBeNull();
  });
});

describe('it is not remembered', () => {
  const nothingKept = async () => {
    expect(flag()).toBeNull();
    await reload('/signin');
    expect(await maxAges()).toEqual([undefined]);
  };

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
      tellStorageChanges(before);
    });
    // Core waits a moment before it believes that the shared storage is empty.
    await screen.findByRole('button', { name: 'Sign In' }, { timeout: 8000 });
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
    expect(await maxAges()).toEqual([undefined]);
  });

  it('a sign-out that cannot be read back is as none', async () => {
    await openSignedIn();
    await signOut();
    block('getItem', (key) => key === flagOf(appId));
    await reload('/signin');
    expect(await maxAges()).toEqual([undefined]);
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

describe('every start after a sign-out asks for a new sign-in', () => {
  const noScreens = () => ({ signInRequired: false });
  const hosted: Array<[string, Options]> = [
    ['with a hosted sign-in', { screens: { hosted_login: true } }],
    ['with an older server', { screens: undefined }],
    ["with the app's own list", { props: () => ({ screens: { signIn: 'redirect', signUp: 'redirect' } }) }],
  ];
  /** The server has not answered the last start. */
  const forgetStart = () => sessionStorage.removeItem(oidcSlotKey);

  it.each(hosted)('%s, by the button and by itself', async (_, options) => {
    await openSignedIn(options);
    await signOut();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await maxAges()).toEqual(['0']);
    for (const path of ['/notes', '/signin', '/signup']) {
      forgetStart();
      await reload(path);
      expect(await maxAges()).toEqual(['0']);
    }
  });

  it('on the way to a hosted sign-up from the form of the app', async () => {
    await openSignedIn({ screens: without('sign_up') });
    await signOut();
    await form();
    await follow('Sign Up', page.network);
    expect(await maxAges()).toEqual(['0']);
    expect(started()[0]).toMatchObject({ prompt: 'create' });
  });

  describe.each([
    ['with signInRequired', {}],
    ['with pages for everybody', { props: noScreens }],
    ['with pages for everybody and an older server', { screens: undefined, props: noScreens }],
  ] as Array<[string, Options]>)('that the app makes at the event of the sign-out, %s', (_, options) => {
    it.each([true, false])('StrictMode %s', async (strict) => {
      await openSignedIn({
        ...options,
        strict,
        children: (fresh) => (
          <>
            <App sdk={fresh} />
            <StartsAtSignOut sdk={fresh} />
          </>
        ),
      });
      await signOut();
      expect(await maxAges()).toEqual(['0']);
    });
  });

  const starters: Array<[string, (maxAge?: number) => Promise<void>]> = [
    [
      'startHostedSignIn',
      async (maxAge) => {
        const options = maxAge === undefined ? undefined : { maxAge };
        await act(async () => void sdk.startHostedSignIn(core, options));
      },
    ],
    ['LoginButton', async (maxAge) => userEvent.click(screen.getByRole('button', { name: `Start ${maxAge ?? 'plain'}` }))],
  ];
  const own: Array<[string, Options]> = [
    ['with a server that has the screens in the app', { props: noScreens }],
    ['with an older server', { screens: undefined, props: noScreens }],
  ];

  describe.each(own)('in an app with pages of its own, %s', (_, options) => {
    it.each(starters)('%s', async (_name, start) => {
      await openSignedIn({ ...options, children: withButtons });
      await signOut();
      await start();
      expect(await maxAges()).toEqual(['0']);
      forgetStart();
      await reload('/notes');
      await screen.findByText('The app');
      await start();
      expect(await maxAges()).toEqual(['0']);
    });

    it.each(starters)('%s with a maxAge of its own', async (_name, start) => {
      await openSignedIn({ ...options, children: withButtons });
      await signOut();
      await start(600);
      expect(await maxAges()).toEqual(['600']);
    });

    it.each(starters)('%s with no sign-out before', async (_name, start) => {
      await open('/notes', { ...options, children: withButtons });
      await screen.findByText('The app');
      await start();
      expect(await maxAges()).toEqual([undefined]);
    });
  });
});

it('with hostedSession a sign-out is refused, and nothing is remembered', async () => {
  await openSignedIn({ props: () => ({ url: origin, hostedSession: true, signInRequired: false }) });
  await expect(core.logOut()).rejects.toThrow('hostedSession');
  await wait();
  expect(flag()).toBeNull();
});
