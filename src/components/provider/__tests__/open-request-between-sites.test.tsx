import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appId, writeOidcSlot } from './support/federated-harness';
import {
  address,
  allInApp,
  follow,
  form,
  openPage,
  openQuery,
  origin,
  type Page,
  parts,
  passflowUrl,
  request,
  starts,
  storeSession,
  wait,
  without,
} from './support/server-screens';

// A sign-in that has started stays the same one while the user moves between the app and the hosted page.

let page: Page;
const open = async (path: string, options: Parameters<typeof openPage>[1]) => {
  page = await openPage(path, options);
};
/** Where the browser was sent, once it was. */
const sentTo = async () => {
  await waitFor(() => expect(page.network.forwards).not.toEqual([]));
  await wait();
  return page.network.forwards.map(parts);
};
const method = { default_method: 'email_or_username' };
const home = { redirectto: `${origin}/` };
/** Left in the address by an earlier step: it does not leave the site. */
const more = '&email=a%40example.com&keep=1&code_sent=1';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  expect(starts(page.network)).toEqual([]);
  page.network.restore();
});

describe('from the app to the hosted page', () => {
  it.each([
    ['Sign Up', '/signin', 'sign_up', '/web/signup', {}],
    ['Forgot Password?', '/signin', 'forgot_password', '/web/forgot-password', { ...method, ...home }],
    ['Sign In', '/signup', 'sign_in', '/web', {}],
    ['Sign In', '/forgot-password', 'sign_in', '/web', {}],
  ] as const)('the link %s on %s', async (name, from, key, to, added) => {
    await open(from + request + more, { screens: without(key) });
    expect(parts(await follow(name, page.network))).toEqual({ page: passflowUrl + to, query: { ...openQuery, ...added } });
  });

  it.each([
    ['/signin', 'sign_in', '/web', '', {}],
    ['/signup', 'sign_up', '/web/signup', '', {}],
    [
      '/forgot-password',
      'forgot_password',
      '/web/forgot-password',
      '&default_method=email_or_username',
      { ...method, ...home },
    ],
  ] as const)('the address %s leaves at once', async (path, key, to, query, added) => {
    await open(path + request + more + query, { screens: without(key) });
    expect(await sentTo()).toEqual([{ page: passflowUrl + to, query: { ...openQuery, ...added } }]);
  });

  it('leaves at once also after a start that got no answer, with no button', async () => {
    await open(`/signup${request}`, { screens: without('sign_up'), before: () => writeOidcSlot({ state: 'other' }) });
    expect(await sentTo()).toEqual([{ page: `${passflowUrl}/web/signup`, query: openQuery }]);
    expect(screen.queryByTestId('hosted-sign-in-signed-out')).toBeNull();
  });

  it('names the app when the address does not', async () => {
    await open('/signin?parent_challenge_id=parent-1', { screens: without('sign_up') });
    expect(parts(await follow('Sign Up', page.network))).toEqual({ page: `${passflowUrl}/web/signup`, query: openQuery });
  });

  it('a new password ends at the redirectUrl of the app', async () => {
    await open(`/signin${request}`, { screens: without('forgot_password'), props: () => ({ redirectUrl: '/home' }) });
    const { query } = parts(await follow('Forgot Password?', page.network));
    expect(query).toEqual({ ...openQuery, ...method, redirectto: `${origin}/home` });
  });

  it("a sign-up that the app's own list sends there keeps the request too", async () => {
    await open(`/signin${request}`, { screens: allInApp, props: () => ({ screens: { signUp: 'redirect' } }) });
    expect(parts(await follow('Sign Up', page.network))).toEqual({ page: `${passflowUrl}/web/signup`, query: openQuery });
  });
});

describe('a signed-in user with an open sign-in goes to the hosted page too', () => {
  const screens = without('sign_up', 'forgot_password');
  const targets = [
    ['Sign Up', '/web/signup', {}],
    ['Forgot Password?', '/web/forgot-password', { ...method, ...home }],
  ] as const;

  it.each(targets)('with the link %s', async (name, to, added) => {
    await open(`/signin${request}`, { screens, before: storeSession });
    const target = parts(await follow(name, page.network));
    expect(target).toEqual({ page: passflowUrl + to, query: { ...openQuery, ...added } });
    await wait();
    expect(location.pathname).not.toBe('/');
    expect(screen.queryByText('The app')).toBeNull();
  });

  it.each([
    ['/signup', {}],
    ['/forgot-password', home],
  ])('at the address %s', async (path, added) => {
    await open(path + request, { screens, before: storeSession });
    expect(await sentTo()).toEqual([{ page: `${passflowUrl}/web${path}`, query: { ...openQuery, ...added } }]);
  });
});

describe('back at the sign-in', () => {
  const callback = { redirect_uri: 'https://rp.example.com/callback', state: 'state' };
  const finished = {
    error: 'invalid_request',
    error_description: 'x',
    id: 'error.auth.flow.parent.completed',
    ...callback,
  };
  const comeBack = (data: Record<string, unknown>, status: number, signedIn = true) =>
    open(`/signin${request}`, {
      screens: allInApp,
      before: (network, sdk) => {
        if (signedIn) storeSession(network, sdk);
        network.endpoints.set('/oidc/requests/parent-1', { data, status });
      },
    });

  it('of a finished request, a signed-in user gets the app and sees only the loading screen on the way', async () => {
    const seen = new Set<string>();
    const observer = new MutationObserver(() => {
      for (const title of ['Checking your session', 'Sign-in not completed']) {
        if (screen.queryByText(title)) seen.add(title);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    await comeBack(finished, 400);
    await waitFor(() => expect(page.network.forwards).toEqual(['/']));
    await wait();
    observer.disconnect();
    expect([...seen]).toEqual(['Checking your session']);
    expect(screen.getByText('Checking your session')).toBeInTheDocument();
    expect(page.network.forwards).toEqual(['/']);
    expect(document.querySelector('input')).toBeNull();
    await page.reload('/');
    expect(await screen.findByText('The app')).toBeInTheDocument();
    expect(page.network.forwards).toEqual([]);
  });

  it('of a finished request, a signed-out user reads that it is over', async () => {
    await comeBack(finished, 400, false);
    expect(await screen.findByText('Sign-in not completed')).toBeInTheDocument();
    expect(screen.getByText(/This sign-in request was already completed/)).toBeInTheDocument();
    await wait();
    expect(screen.queryByText('The app')).toBeNull();
    expect(page.network.forwards).toEqual([]);
  });

  it('of an open request, a signed-in user gets the form', async () => {
    await comeBack({ request_id: 'parent-1', ...callback }, 200);
    await form();
    await wait(200);
    expect(await form()).toBeInTheDocument();
    expect(screen.queryByText('The app')).toBeNull();
    expect(address()).toBe(`/signin${request}`);
    expect(page.network.forwards).toEqual([]);
  });
});

describe('from one screen of the app to another', () => {
  it.each([
    ['/signin', 'Sign Up', '/signup'],
    ['/signin', 'Forgot Password?', '/forgot-password'],
    ['/signup', 'Sign In', '/signin'],
    ['/forgot-password', 'Sign In', '/signin'],
  ])('on %s, %s', async (from, name, to) => {
    await open(from + request, { screens: allInApp });
    expect(await follow(name, page.network)).toBeUndefined();
    await waitFor(() => expect(location.pathname).toBe(to));
    await wait();
    expect(Object.fromEntries(new URLSearchParams(location.search))).toMatchObject(openQuery);
    expect(page.network.forwards).toEqual([]);
  });

  it('there and back', async () => {
    await open(`/signin${request}`, { screens: allInApp });
    await follow('Sign Up', page.network);
    await follow('Sign In', page.network);
    await form();
    await waitFor(() => expect(address()).toBe(`/signin${request}`));
  });
});

type Sdk = Parameters<NonNullable<NonNullable<Parameters<typeof openPage>[1]>['children']>>[0];
const HostedPage = ({ sdk }: { sdk: Sdk }) => (
  <>
    <sdk.PassflowFlow pathPrefix='/web' />
    {sdk.useAppSettings().appSettings && <p>Settings read</p>}
  </>
);

describe('on the hosted page', () => {
  const app = 'https://x.example/app';
  const hosted = async (path: string, screens: Record<string, unknown> | undefined) => {
    await open(path, {
      screens: screens && { ...screens, base_url: app },
      settings: { pkce_enabled: false },
      props: () => ({ url: origin, hostedSession: true }),
      children: (sdk) => <HostedPage sdk={sdk} />,
      before: ({ endpoints }) => {
        const error = { id: 'error.api.hosted_session.required', status: 401, message: 'x', location: '', time: '' };
        endpoints.set('/auth/session/info', { status: 401, data: { error } });
      },
    });
    // The links to the app are there with the settings.
    await screen.findByText('Settings read');
  };
  const signInIsHosted = without('sign_in');
  const signInIsInApp = without('sign_up', 'forgot_password');

  it.each([
    ['Sign Up', '/web/signin', '/signup', {}, signInIsHosted],
    ['Forgot Password?', '/web/signin', '/forgot-password', method, signInIsHosted],
    ['Sign In', '/web/signup', '/signin', {}, signInIsInApp],
    ['Sign In', '/web/forgot-password', '/signin', {}, signInIsInApp],
  ])('%s on %s goes to the app and keeps the request', async (name, from, to, added, screens) => {
    await hosted(from + request + more, screens);
    expect(parts(await follow(name, page.network))).toEqual({ page: app + to, query: { ...openQuery, ...added } });
  });

  it.each([
    ['Sign Up', '/web/signin', '/web/signup', signInIsInApp],
    ['Forgot Password?', '/web/signin', '/web/forgot-password', signInIsInApp],
    ['Sign In', '/web/signup', '/web/signin', signInIsHosted],
    ['Sign In', '/web/forgot-password', '/web/signin', signInIsHosted],
    ['Sign Up', '/web/signin', '/web/signup', undefined],
    ['Sign In', '/web/signup', '/web/signin', undefined],
  ])('%s on %s stays there when that flow is hosted (%#)', async (name, from, to, screens) => {
    await hosted(from + request, screens);
    expect(await follow(name, page.network)).toBeUndefined();
    await waitFor(() => expect(location.pathname).toBe(to));
    await wait();
    expect(page.network.forwards).toEqual([]);
  });

  it.each([
    ['/web', '/web/signin'],
    ['/web/signin', '/web/signin'],
    ['/web/signup', '/web/signup'],
    ['/web/forgot-password', '/web/forgot-password'],
    ['/web/password/reset?token=t', '/web/password/reset'],
    ['/web/no-such-page', '/web/signin'],
  ])('%s never goes to its own version in the app', async (path, shown) => {
    await hosted(path.includes('?') ? path : path + request, allInApp);
    await waitFor(() => expect(document.querySelector('input')).not.toBeNull());
    await wait();
    expect(location.pathname).toBe(shown);
    expect(page.network.forwards).toEqual([]);
  });

  it('the link to a forgotten password at a hash route has the query before the hash', async () => {
    await hosted(`/web/signin${request}`, { ...signInIsHosted, forgot_password: '/#/forgot-password' });
    const href = await follow('Forgot Password?', page.network);
    expect(parts(href)).toEqual({ page: `${app}/`, query: { ...openQuery, ...method } });
    expect(new URL(href ?? '').hash).toBe('#/forgot-password');
  });

  it('has no links to flows with no page', async () => {
    await hosted(`/web/signin${request}`, { hosted_login: false, sign_in: '/signin' });
    await form();
    expect(screen.queryAllByRole('link')).toEqual([]);
  });

  it('without a request the link names no request', async () => {
    await hosted(`/web/signup?appid=${appId}`, signInIsInApp);
    const { page: target, query } = parts(await follow('Sign In', page.network));
    expect(target).toBe(`${app}/signin`);
    expect(query).not.toHaveProperty('parent_challenge_id');
  });
});
