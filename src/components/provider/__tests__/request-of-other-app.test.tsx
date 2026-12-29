import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { passflowSettingsFixture } from '../../../../tests/unit/support/passflow-fixtures';
import { appId, factorAnswer, jwt, type Network, sendAxiosThroughXhr } from './support/federated-harness';
import {
  address,
  allInApp,
  follow,
  form,
  openPage,
  origin,
  type Page,
  parts,
  passflowUrl,
  wait,
  without,
} from './support/server-screens';

// The server sends the sign-in of another app to the screens of this one, with that app and its request in the address.

const otherApp = 'third-party-app';
const openQuery = { appid: otherApp, parent_challenge_id: 'parent-1' };
const request = `?${new URLSearchParams(openQuery)}`;
const callback = 'https://third-party.example.com/callback?code=c&state=s';
const password = 'Str0ng!passw0rd#2026';

let page: Page;
type Options = NonNullable<Parameters<typeof openPage>[1]>;
const open = async (path: string, { before, ...options }: Options = {}) => {
  page = await openPage(path, {
    screens: allInApp,
    ...options,
    before: (network, sdk) => {
      network.endpoints.set('/oidc/requests/parent-1', { data: { request_id: 'parent-1' } });
      network.endpoints.set('/auth/session/exchange', { data: {}, status: 401 });
      sendAxiosThroughXhr();
      before?.(network, sdk);
    },
  });
};
const clientOf = ({ headers }: Network['requests'][number]) => new Headers(headers).get('X-Passflow-ClientID');
/** The apps the requests were sent for. The request itself is read without one. */
const clients = () => [
  ...new Set(page.network.requests.filter(({ path }) => !path.startsWith('/oidc/requests/')).map(clientOf)),
];
const sent = (path: string) => page.network.requests.filter((request) => request.path === path);
const fill = async () => {
  await userEvent.type(await screen.findByLabelText(/^Email/), 'person@example.com');
  await userEvent.type(await screen.findByLabelText('Password'), password);
};
const answerWith = (path: string, data: unknown) => (network: Network) => {
  network.endpoints.set(path, { data });
};

/** What this app keeps in the browser for its own user. */
const ownTokens = (claims: Record<string, unknown> = {}) => ({
  access_token: jwt({ type: 'access', aud: [appId], ...claims }),
  refresh_token: jwt({ type: 'refresh', aud: [appId] }),
  id_token: jwt({ type: 'id_token', aud: [appId], email: 'own@example.com' }),
});
const signIn =
  (tokens = ownTokens()): NonNullable<Options['before']> =>
  (_, { Passflow }) => {
    const earlier = new Passflow({ url: passflowUrl, appId, parseQueryParams: false });
    earlier.setTokens(tokens as never);
    earlier.dispose();
  };
const storedTokens = () => Object.entries({ ...localStorage }).filter(([, value]) => String(value).includes('.signature'));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => page.network.restore());

describe('with the request of another app', () => {
  it.each(['appid', 'app_id', 'appId'])('%s names the app of the settings and of the session exchange', async (name) => {
    await open(`/signin?${name}=${otherApp}&parent_challenge_id=parent-1`);
    await form();
    await waitFor(() => expect(sent('/auth/session/exchange')).toHaveLength(1));
    expect(sent('/app/settings')).not.toEqual([]);
    expect(clients()).toEqual([otherApp]);
  });

  it('a password signs in for that app and the browser goes where the answer says', async () => {
    await open(`/signin${request}`, {
      props: () => ({ scopes: ['own:scope'], createTenantForNewUser: true }),
      before: answerWith('/auth/login', { redirect_url: callback }),
    });
    await fill();
    await userEvent.click(await form());
    await waitFor(() => expect(page.network.forwards).toEqual([callback]));
    expect(sent('/auth/login').map(({ body }) => body)).toEqual([expect.objectContaining({ parent_challenge_id: 'parent-1' })]);
    expect(JSON.stringify(sent('/auth/login'))).not.toContain('own:scope');
    expect(clients()).toEqual([otherApp]);
  });

  it('a new account is made for that app and the browser goes where the answer says', async () => {
    await open(`/signup${request}`, {
      props: () => ({ createTenantForNewUser: true }),
      before: answerWith('/auth/register', { redirect_url: callback }),
    });
    await fill();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign Up' }));
    await waitFor(() => expect(page.network.forwards).toEqual([callback]));
    const [{ body } = { body: {} }] = sent('/auth/register');
    expect(body).toMatchObject({ parent_challenge_id: 'parent-1' });
    expect(body.create_tenant).not.toBe(true);
    expect(clients()).toEqual([otherApp]);
  });

  it('the second factor keeps the app and the request', async () => {
    await open(`/signin${request}`, { before: answerWith('/auth/login', factorAnswer()) });
    await fill();
    await userEvent.click(await form());
    await waitFor(() => expect(location.pathname).toBe('/two-factor-verify'));
    expect(Object.fromEntries(new URLSearchParams(location.search))).toMatchObject(openQuery);
    await wait();
    expect(clients()).toEqual([otherApp]);
  });

  it.each([
    ['Sign Up', '/signin', 'sign_up', '/web/signup', {}],
    [
      'Forgot Password?',
      '/signin',
      'forgot_password',
      '/web/forgot-password',
      { default_method: 'email_or_username', redirectto: `${origin}/` },
    ],
    ['Sign In', '/signup', 'sign_in', '/web', {}],
  ] as const)('the link %s to the hosted page names that app', async (name, from, key, to, added) => {
    await open(from + request, { screens: without(key) });
    expect(parts(await follow(name, page.network))).toEqual({ page: passflowUrl + to, query: { ...openQuery, ...added } });
  });

  it('an emailed link is completed for that app', async () => {
    const link = `?app_id=${otherApp}&challenge_id=link-1&otp=123456&parent_challenge_id=parent-1`;
    await open(`/signin${link}`, { before: answerWith('/auth/passwordless/complete', { redirect_url: callback }) });
    await waitFor(() => expect(page.network.forwards).toEqual([callback]));
    expect(sent('/auth/passwordless/complete')).toHaveLength(1);
    expect(clients()).toEqual([otherApp]);
  });
});

it("this app's own backend is never asked for the other app", async () => {
  const bff = `${origin}/bff`;
  await open(`/signin${request}`, {
    props: () => ({
      tokenExchange: {
        enabled: true,
        callbackUrl: `${bff}/callback`,
        statusUrl: `${bff}/status`,
        refreshUrl: `${bff}/refresh`,
        logoutUrl: `${bff}/logout`,
      },
    }),
    before: (network) => {
      for (const path of ['callback', 'status', 'refresh', 'logout'])
        network.endpoints.set(`/bff/${path}`, { data: { authenticated: true } });
      network.endpoints.set('/auth/login', { data: { redirect_url: callback } });
    },
  });
  await fill();
  await userEvent.click(await form());
  await waitFor(() => expect(page.network.forwards).toEqual([callback]));
  await wait();
  expect(page.network.requests.filter(({ path }) => path.startsWith('/bff/'))).toEqual([]);
});

it('a provider that finds its own app itself keeps what its props ask for', async () => {
  await open(`/signup?appid=${appId}&parent_challenge_id=parent-1`, {
    props: () => ({ appId: undefined, createTenantForNewUser: true }),
    before: (network) => {
      network.endpoints.set('/settings', { data: { ...passflowSettingsFixture, login_app: { app_id: appId } } });
      network.endpoints.set('/auth/register', { data: { redirect_url: callback } });
    },
  });
  await fill();
  await userEvent.click(await screen.findByRole('button', { name: 'Sign Up' }));
  await waitFor(() => expect(sent('/auth/register')).toHaveLength(1));
  expect(sent('/auth/register')[0]?.body).toMatchObject({ create_tenant: true });
});

describe('without a request', () => {
  it('appid in the address changes nothing', async () => {
    await open(`/signup?appid=${otherApp}`, { screens: allInApp, settings: { public_client: false } });
    await screen.findByRole('button', { name: 'Sign Up' });
    await wait();
    expect(clients()).toEqual([appId]);
  });

  it('an emailed link is completed for this app', async () => {
    await open(`/signin?app_id=${otherApp}&challenge_id=link-1&otp=123456`, {
      before: (network) => network.endpoints.set('/auth/passwordless/complete', new Promise(() => undefined)),
    });
    await waitFor(() => expect(sent('/auth/passwordless/complete')).toHaveLength(1));
    expect(clients()).toEqual([appId]);
  });
});

describe('a user who is signed in to this app', () => {
  it.each([
    ['a live session', ownTokens()],
    ['an expired access token', ownTokens({ exp: 1_000 })],
  ])('keeps %s, and nothing of it goes to the server for the other app', async (_, tokens) => {
    await open(`/signin${request}`, {
      before: (network, sdk) => {
        signIn(tokens)(network, sdk);
        network.endpoints.set('/auth/login', { data: { redirect_url: callback } });
      },
    });
    const before = storedTokens();
    expect(before).not.toEqual([]);
    await fill();
    await userEvent.click(await form());
    await waitFor(() => expect(page.network.forwards).toEqual([callback]));
    await wait();
    expect(storedTokens()).toEqual(before);
    expect(sent('/auth/refresh')).toEqual([]);
    const everything = JSON.stringify(page.network.requests);
    for (const token of Object.values(tokens)) expect(everything).not.toContain(token);
    expect(clients()).toEqual([otherApp]);
  });

  it('is signed in on the next page load without the request', async () => {
    await open(`/signin${request}`, { before: signIn() });
    await form();
    expect(screen.queryByText('The app')).toBeNull();
    page.network.requests.length = 0;
    await page.reload('/');
    expect(await screen.findByText('The app')).toBeInTheDocument();
    expect(address()).toBe('/');
    await waitFor(() => expect(sent('/app/settings')).not.toEqual([]));
    expect(clients()).toEqual([appId]);
  });
});
