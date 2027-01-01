import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appId, authTokens } from './support/federated-harness';
import {
  address,
  allInApp,
  answerOf,
  form,
  openPage,
  type Page,
  request,
  starts,
  startsMade,
  storeSession,
  wait,
  without,
} from './support/server-screens';

// prompt=login always shows the login form, also to a person with a stored session.

type Options = NonNullable<Parameters<typeof openPage>[1]>;
const query = `?appid=${appId}&prompt=login`;
let page: Page;
const open = async (path: string, options: Options) => {
  page = await openPage(path, { before: storeSession, settings: { pkce_enabled: false }, ...options });
  page.network.endpoints.set('/auth/login', { data: authTokens() });
};
const logIn = async () => {
  await form();
  await userEvent.type(screen.getByLabelText('Email'), 'reader@example.test');
  await userEvent.type(screen.getByLabelText('Password'), 'Str0ngPassword!724');
  await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
};
const inCode: Options['props'] = ({ passflowScreens }) => ({ signInRequired: false, screens: passflowScreens });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => page.network.restore());

it.each<[string, string, Options['props']]>([
  ['at its own address', '/signin', inCode],
  [
    'at the home page',
    '/',
    ({ SignIn, passflowScreens }) => ({
      signInRequired: false,
      screens: { ...passflowScreens, signIn: { component: SignIn, route: '/' } },
    }),
  ],
])('the form of the app shows %s, and a login there opens the app', async (_where, path, props) => {
  await open(path + query, { props });
  await form();
  await wait();
  expect(screen.queryByText('The app')).toBeNull();
  await logIn();
  await screen.findByText('The app');
  await wait();
  expect(screen.getByText('The app')).toBeInTheDocument();
  expect(address()).not.toContain('prompt');
  expect(page.network.forwards).toEqual([]);
});

it('without it the app opens', async () => {
  await open(`/signin?appid=${appId}`, { props: inCode });
  await screen.findByText('The app');
  expect(address()).toBe('/');
});

it.each([
  ['in the app', '/signin' + query, allInApp],
  ['at a hash route', `/?appid=${appId}#/signin?prompt=login`, { ...allInApp, sign_in: '/#/signin' }],
  ['on the hosted page', '/signin' + query, without('sign_in')],
])('a login that starts at the server asks for the credentials once: the form %s', async (_where, path, screens) => {
  await open(path, { screens });
  await startsMade(page.network);
  await wait();
  expect(starts(page.network)).toEqual([expect.objectContaining({ max_age: '0' })]);
  const answer = `/${answerOf(page.network, starts(page.network)[0]!)}`;

  if (screens.sign_in === '/signin') {
    await page.reload(`/signin${request}`);
    await form();
    expect(page.network.forwards).toEqual([]);
  }
  await page.reload(answer);
  await screen.findByText('The app');
  await waitFor(() => expect(address()).toBe('/'));
  expect(page.network.forwards).toEqual([]);
});

it('a person who is not logged in gets the form too, not the session of the server', async () => {
  await open('/signin' + query, { screens: allInApp, before: undefined });
  expect(await startsMade(page.network)).toEqual([expect.objectContaining({ max_age: '0' })]);
});

describe('with an SSO connection in the address', () => {
  const withConnection = `/signin?appid=${appId}&connection=okta-1`;
  const iss = `&iss=${encodeURIComponent('https://auth.example.com')}`;
  const notLoggedIn = { before: undefined };

  it.each<[string, string, Options]>([
    ['a hosted sign-in', '', { screens: without('sign_in'), ...notLoggedIn }],
    ['a hosted sign-in of a signed-in person', '', { screens: without('sign_in') }],
    ['a hosted sign-in the server opened', iss, { screens: without('sign_in'), ...notLoggedIn }],
    ['a form of the app that asks the server first', iss, { screens: allInApp, ...notLoggedIn }],
  ])('%s keeps the connection and asks for the credentials', async (_, added, options) => {
    await open(`${withConnection}${added}&prompt=login`, options);
    await startsMade(page.network);
    await wait();
    expect(starts(page.network)).toEqual([expect.objectContaining({ connection: 'okta-1', max_age: '0' })]);
  });

  it('after an error the button asks for the credentials, without the connection as before', async () => {
    await open(`${withConnection}&prompt=login&error=x`, { screens: without('sign_in'), ...notLoggedIn });
    if (starts(page.network).length === 0) await userEvent.click(await screen.findByRole('button'));
    const made = await startsMade(page.network);
    expect(made).toEqual([expect.objectContaining({ max_age: '0' })]);
    expect(made[0]).not.toHaveProperty('connection');
  });

  it('without prompt=login nothing asks for the credentials', async () => {
    await open(withConnection, { screens: without('sign_in'), ...notLoggedIn });
    const made = await startsMade(page.network);
    expect(made).toEqual([expect.objectContaining({ connection: 'okta-1' })]);
    expect(made[0]).not.toHaveProperty('max_age');
  });
});

it("a login that ends on the form's own address opens the app after a reload", async () => {
  const props: Options['props'] = ({ passflowScreens }) => ({
    signInRequired: false,
    screens: passflowScreens,
    redirectUrl: '/signin',
  });
  await open('/signin' + query, { props });
  await logIn();
  await screen.findByText("You're signed in");
  expect(address()).toBe(`/signin?appid=${appId}`);
  await page.reload(address());
  await screen.findByText('The app');
});
