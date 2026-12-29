import type { Passflow } from '@passflow/core';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appId, authTokens, type Network, sendAxiosThroughXhr, writeOidcSlot, writeSlot } from './support/federated-harness';
import {
  address,
  allInApp,
  answerOf,
  follow,
  form,
  openPage,
  origin,
  type Page,
  request,
  starts,
  startsMade,
  storeSession,
  wait,
} from './support/server-screens';

// The sign-in and the sign-up of the app ask the server first, so a user who is signed in at another app sees no form.

const askedPage = 'passflow_return_to';
let page: Page;
const open = async (path: string, options: Parameters<typeof openPage>[1] = {}) => {
  page = await openPage(path, { screens: allInApp, ...options });
};
const forwards = () => page.network.forwards;
const started = () => starts(page.network);
const firstStart = async () => (await startsMade(page.network))[0]!;
const passwordInput = () => document.querySelector('input[type=password]');
const passwordForm = () => waitFor(() => expect(passwordInput()).not.toBeNull());
const publicApp = () => ({ signInRequired: false, screens: {} });
/** The core instance of the page, for a sign-out by the app. */
let core: Passflow;
type Children = NonNullable<NonNullable<Parameters<typeof openPage>[1]>['children']>;
const App = ({ sdk }: { sdk: Parameters<Children>[0] }) => {
  core = sdk.usePassflow();
  return <p>The app</p>;
};
const app: Children = (sdk) => <App sdk={sdk} />;
const signOut = () =>
  act(async () => {
    await core.logOut();
  });
const signIn = async () => {
  await form();
  await userEvent.type(screen.getByLabelText('Email'), 'reader@example.test');
  await userEvent.type(screen.getByLabelText('Password'), 'Str0ngPassword!724');
  await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
};
/** Notes every moment at which a password could be typed. */
const watchForForms = () => {
  const seen: string[] = [];
  const observer = new MutationObserver(() => {
    if (document.querySelector('input')) seen.push(address());
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return { seen, stop: () => observer.disconnect() };
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => page.network.restore());

describe('the way there', () => {
  it.each([
    ['/signin', undefined],
    ['/signup', 'create'],
  ])('%s goes to the server once, with prompt %s', async (path, prompt) => {
    await open(path);
    await firstStart();
    await wait();
    expect(started()).toHaveLength(1);
    expect(forwards()).toHaveLength(1);
    expect(started()[0]).toMatchObject({ client_id: appId, redirect_uri: `${origin}/`, response_type: 'code' });
    expect(started()[0]?.prompt).toBe(prompt);
    expect(screen.getByTestId('hosted-sign-in-starting')).toBeInTheDocument();
    expect(document.querySelector('input')).toBeNull();
  });

  it.each(['/app', '/app/'])('comes back to the start of an app at %s', async (path) => {
    await open('/app/signin', { screens: { ...allInApp, base_url: origin + path } });
    await firstStart();
    expect(started().map(({ redirect_uri }) => redirect_uri)).toEqual([`${origin}/app/`]);
  });

  it('comes back to redirectUrl when the app names one', async () => {
    await open('/signin', { props: () => ({ redirectUrl: '/home' }) });
    await firstStart();
    expect(started().map(({ redirect_uri }) => redirect_uri)).toEqual([`${origin}/home`]);
  });

  it('starts from any page that needs a sign-in, and remembers it', async () => {
    await open('/notes?id=7#a');
    await firstStart();
    expect(started()).toHaveLength(1);
    expect(address()).toBe('/signin');
    expect(sessionStorage.getItem(askedPage)).toBe('/notes?id=7#a');
  });

  it('starts at the sign-in of an app with public pages', async () => {
    await open('/signin', { props: publicApp });
    await firstStart();
    expect(started()).toHaveLength(1);
  });

  it("starts at the app's own component when the server has it there", async () => {
    await open('/signin', { props: () => ({ screens: { signIn: { component: () => <p>My sign-in</p> } } }) });
    await firstStart();
    expect(started()).toHaveLength(1);
  });
});

describe('a request in the address of an ordinary page', () => {
  /** What stays the same from one start to the next. */
  const sameEachTime = ({ state: _state, nonce: _nonce, code_challenge: _challenge, ...rest }: Record<string, string>) => rest;

  it.each([
    ['with the sign-in in the app', allInApp, '/signin'],
    ['with an older server', undefined, '/notes'],
  ])('%s: a new sign-in starts, as without it', async (_, screens, at) => {
    await open('/notes', { screens });
    const plain = sameEachTime(await firstStart());
    page.network.restore();
    await open('/notes?parent_challenge_id=old', { screens });
    const start = await firstStart();
    await wait();
    expect(forwards()).toHaveLength(1);
    expect(sameEachTime(start)).toEqual(plain);
    expect(Object.values(start)).not.toContain('old');
    expect(location.pathname).toBe(at);
  });
});

describe('back with a request', () => {
  it.each(['/signin', '/signup'])('%s shows the form and starts nothing', async (path) => {
    await open(path);
    await firstStart();
    await page.reload(path + request);
    await passwordForm();
    await wait();
    expect(forwards()).toEqual([]);
    expect(address()).toBe(path + request);
  });

  it.each(['/signin', '/signup'])('%s that lost its query shows the form and starts nothing', async (path) => {
    await open(path);
    await firstStart();
    for (const _ of [1, 2]) {
      await page.reload(path);
      await passwordForm();
      await wait();
      expect(forwards()).toEqual([]);
    }
  });

  it('by the Back button of the browser starts nothing by itself', async () => {
    await open('/signin');
    await firstStart();
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });
    await waitFor(() => expect(screen.queryByTestId('hosted-sign-in-starting')).toBeNull());
    await wait();
    expect(started()).toHaveLength(1);
  });
});

describe('the form shows at once', () => {
  const direct = async (path: string, options?: Parameters<typeof openPage>[1]) => {
    await open(path, options);
    await form();
    expect(forwards()).toEqual([]);
  };

  it.each([
    ['with a request', `/signin${request}`],
    ['with the challenge of an email', '/signin?challenge_id=c'],
    ['with an invitation', '/signin?invite_token=t'],
  ])('%s', async (_, path) => {
    await direct(path);
  });

  it('also the sign-up with an invitation', async () => {
    await open('/signup?invite_token=t');
    expect(await screen.findByRole('button', { name: 'Sign Up' })).toBeInTheDocument();
    expect(forwards()).toEqual([]);
  });

  it('or the error in the address', async () => {
    await open('/signin?error=access_denied');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(forwards()).toEqual([]);
  });

  it('on the return of a social sign-in that failed', async () => {
    await open('/?code=landing-code&user_state=state', { before: () => writeSlot() });
    await page.network.releaseExchange({ error: { id: 'x', message: 'x', status: 400 } }, 400);
    await waitFor(() => expect(address()).toBe('/signin'));
    await screen.findByRole('alert');
    await wait();
    expect(forwards()).toEqual([]);
  });

  it('after the button of a return that failed', async () => {
    let settings: { mock: { results: Array<{ value: unknown }> } } | undefined;
    await open('/?error=access_denied&state=landing-state', {
      before: (_, sdk) => {
        writeOidcSlot({ state: 'landing-state' });
        settings = vi.spyOn(sdk.Passflow.prototype, 'getAppSettings');
      },
    });
    const again = await screen.findByRole('button', { name: 'Sign in again' });
    // The settings say that the form is in the app.
    await waitFor(() => expect(settings?.mock.results).not.toEqual([]));
    await act(async () => void (await Promise.all((settings?.mock.results ?? []).map(({ value }) => value))));
    expect(forwards()).toEqual([]);
    await userEvent.click(again);
    await form();
    expect(forwards()).toEqual([]);
  });

  it('when an earlier start in this tab got no answer', async () => {
    await direct('/signin', { before: () => writeOidcSlot({ state: 'other' }) });
  });

  it('when the server has the sign-in on another origin', async () => {
    await direct('/signin', { screens: { ...allInApp, base_url: 'https://x.example' } });
  });

  it('when the app has the sign-in at an address of its own', async () => {
    const component = ({ redirectUrl }: { redirectUrl: string }) => <button type='button'>Sign In {redirectUrl && ''}</button>;
    await direct('/enter', { props: () => ({ screens: { signIn: { component, route: '/enter' } } }) });
  });
});

describe('a start that core refuses', () => {
  it.each([
    ['a cookie app', { token_delivery: 'cookie' }],
    ['an app with a client secret', { public_client: false }],
  ])('%s shows the form and logs no error', async (_, settings) => {
    await open('/signin', { settings });
    await form();
    expect(forwards()).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
    expect(address()).toBe('/signin');
  });

  it.each(['/signin', '/signup'])('no https: %s shows the form', async (path) => {
    await open(path, {
      before: () => {
        vi.stubGlobal('isSecureContext', false);
        vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
      },
    });
    await passwordForm();
    expect(forwards()).toEqual([]);
  });

  it('a blocked storage: the form shows', async () => {
    await open('/signin', {
      before: () => {
        const setItem = Storage.prototype.setItem;
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
          if (this === sessionStorage) throw new Error('blocked');
          setItem.call(this, name, value);
        });
      },
    });
    await form();
    expect(forwards()).toEqual([]);
  });

  it('is not tried again at the other form of the page', async () => {
    let start: { mock: { calls: unknown[][] } } | undefined;
    await open('/signin', {
      before: (_, sdk) => {
        start = vi.spyOn(sdk.Passflow.prototype, 'authRedirect').mockRejectedValue(new Error('refused'));
      },
    });
    await form();
    await follow('Sign Up', page.network);
    expect(await screen.findByRole('button', { name: 'Sign Up' })).toBeInTheDocument();
    await follow('Sign In', page.network);
    await form();
    expect(start?.mock.calls).toHaveLength(1);
  });
});

describe('a user who is signed in at another app', () => {
  it.each([
    ['/notes?id=7', '/notes?id=7'],
    ['/signin', '/'],
  ])('at %s is signed in and never sees a form', async (path, end) => {
    const forms = watchForForms();
    await open(path);
    await page.reload(`/${answerOf(page.network, await firstStart())}`);
    expect(await screen.findByText('The app')).toBeInTheDocument();
    await waitFor(() => expect(address()).toBe(end));
    expect(forwards()).toEqual([]);
    await wait();
    forms.stop();
    expect(forms.seen).toEqual([]);
  });

  it('in an app at a path ends inside that app', async () => {
    const screens = { ...allInApp, base_url: `${origin}/app` };
    await open('/app/signin', { screens });
    await page.reload(`/app/${answerOf(page.network, await firstStart())}`);
    expect(await screen.findByText('The app')).toBeInTheDocument();
    await waitFor(() => expect(address()).toBe('/app/'));
  });
});

it('a user with a session here gets the app, not a trip', async () => {
  await open('/signin', { before: storeSession });
  expect(await screen.findByText('The app')).toBeInTheDocument();
  await waitFor(() => expect(address()).toBe('/'));
  await wait();
  expect(forwards()).toEqual([]);
});

describe('after a sign-out', () => {
  const logoutOf = (network: Network) => network.endpoints.set('/user/logout', { data: { status: 'ok' } });

  const fromTheServer = async () => {
    await open('/notes', { children: app });
    await page.reload(`/${answerOf(page.network, await firstStart())}`);
    await screen.findByText('The app');
    logoutOf(page.network);
  };
  /** The whole way: to the server, back with a request, the password here, and the answer to the app. */
  const fromTheFormWithRequest = async () => {
    await open('/notes', { children: app, settings: { pkce_enabled: false }, before: sendAxiosThroughXhr });
    const answer = `/${answerOf(page.network, await firstStart())}`;
    page.network.endpoints.set('/auth/login', { data: { redirect_url: origin + answer } });
    await page.reload(`/signin${request}`);
    await signIn();
    await waitFor(() => expect(forwards()).toEqual([origin + answer]));
    await page.reload(answer);
    await screen.findByText('The app');
    await waitFor(() => expect(address()).toBe('/notes'));
    logoutOf(page.network);
  };
  /** No request: here the form showed because an earlier start got no answer. */
  const fromTheForm = async () => {
    await open('/signin', {
      children: app,
      settings: { pkce_enabled: false },
      before: () => writeOidcSlot({ state: 'other' }),
    });
    page.network.endpoints.set('/auth/login', { data: authTokens() });
    await signIn();
    await screen.findByText('The app');
    logoutOf(page.network);
  };

  it.each([
    ['a session from the server', fromTheServer, ['/oidc/end_session']],
    ['a session from the form with a request', fromTheFormWithRequest, ['/oidc/end_session']],
    ['a session from the form alone', fromTheForm, []],
  ] as const)('%s: the open page shows the form and starts no sign-in', async (_, come, left) => {
    await come();
    await signOut();
    await form();
    await waitFor(() => expect(address()).toBe('/signin'));
    await waitFor(() => expect(forwards().map((href) => new URL(href).pathname)).toEqual(left));
    await follow('Sign Up', page.network);
    await screen.findByRole('button', { name: 'Sign Up' });
    await wait();
    expect(passwordInput()).not.toBeNull();
    expect(started()).toEqual([]);
  });

  it.each([
    ['a session from the server', fromTheServer],
    ['a session from the form with a request', fromTheFormWithRequest],
  ] as const)('%s: a new page load asks the server again, and its request brings the form', async (_, come) => {
    await come();
    await signOut();
    await page.reload('/signin');
    expect(await firstStart()).toHaveProperty('max_age', '0');
    expect(started()).toHaveLength(1);
    expect(screen.queryByText('The app')).toBeNull();
    expect(document.querySelector('input')).toBeNull();
    await page.reload(`/signin${request}`);
    await form();
    expect(forwards()).toEqual([]);
  });

  it('a session from the form alone after an unanswered start: a new page load shows the form', async () => {
    await fromTheForm();
    await signOut();
    await page.reload('/signin');
    await form();
    expect(forwards()).toEqual([]);
  });

  it('an app with a client secret: a new page load shows the form', async () => {
    await open('/notes', { children: app, settings: { public_client: false }, before: storeSession });
    logoutOf(page.network);
    await signOut();
    await page.reload('/signin');
    await form();
    expect(forwards()).toEqual([]);
  });
});

it('a session that ran out in the open page shows the form and keeps the page', async () => {
  await open('/notes', {
    children: app,
    before: (network, sdk) => {
      storeSession(network, sdk);
      const error = { id: 'error.auth.refresh', message: 'over', status: 401 };
      network.endpoints.set('/auth/refresh', { status: 401, data: { error } });
    },
  });
  // Core waits between the tries.
  for (const _ of [1, 2, 3]) await act(async () => void (await core.refreshToken().catch(() => undefined)));
  await form();
  await waitFor(() => expect(sessionStorage.getItem(askedPage)).toBe('/notes'));
  expect(forwards()).toEqual([]);
}, 15_000);
