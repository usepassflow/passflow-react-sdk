import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authTokens, jwt } from './support/federated-harness';
import {
  address,
  allInApp,
  form,
  openPage,
  type Page,
  starts,
  startsMade,
  storeSession,
  wait,
  without,
} from './support/server-screens';

// After a recovery or a password reset, Log in always shows the login form, also after a reload.

type Options = NonNullable<Parameters<typeof openPage>[1]>;
type Props = NonNullable<Options['props']>;
const password = 'N3w-Str0ng!Password';
let page: Page;
const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));
const open = async (path: string, options: Options) => {
  page = await openPage(path, {
    settings: { pkce_enabled: false },
    ...options,
    before: (network, sdk) => {
      storeSession(network, sdk);
      const { endpoints } = network;
      endpoints.set('/auth/recovery/verify', {
        data: { next: 'set_up', expires_in: 600, set_up: ['password'], recovery_session: 'session' },
      });
      endpoints.set('/auth/recovery/password', { data: { status: 'recovered', set_up: 'password', removed: [] } });
      endpoints.set('/auth/password/change', { data: { status: 'password_changed', redirect_url: '/orders' } });
      endpoints.set('/auth/login', { data: authTokens() });
    },
  });
};
const savePassword = async () => {
  await userEvent.type(await screen.findByLabelText('New password'), password);
  await press('Save new password');
  await press('Log in');
};
const ways = [
  {
    kind: 'recovery',
    path: '/recovery#recovery_token=AB12&user_id=u1',
    end: undefined,
    finish: async () => {
      await press('Continue');
      await press('Set a password');
      await savePassword();
    },
  },
  {
    kind: 'password reset',
    path: `/password/reset?token=${jwt({ type: 'reset' })}`,
    end: '/orders',
    finish: savePassword,
  },
];
const logIn = async () => {
  await form();
  await userEvent.type(screen.getByLabelText('Email'), 'reader@example.test');
  await userEvent.type(screen.getByLabelText('Password'), password);
  await press('Sign In');
};
const inCode: Props = ({ passflowScreens }) => ({ signInRequired: false, screens: passflowScreens });
const atHome: Props = ({ SignIn, passflowScreens }) => ({
  signInRequired: false,
  screens: { ...passflowScreens, signIn: { component: SignIn, route: '/' } },
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => page.network.restore());

describe.each(ways)('after a $kind', ({ path, end, finish }) => {
  it.each<[string, string, Props]>([
    ['at its own address', '/signin', inCode],
    ['on the home page', '/', atHome],
  ])('the form %s shows, also after a reload, and a login opens the app', async (_, form_, props) => {
    await open(path, { props });
    await finish();
    await form();
    expect(address()).toBe(`${form_}?prompt=login`);
    await page.reload(address());
    await form();
    await wait();
    expect(screen.queryByText('The app')).toBeNull();
    await logIn();
    await screen.findByText('The app');
    await wait();
    expect(screen.getByText('The app')).toBeInTheDocument();
    expect(address()).toBe('/');
    expect(page.network.forwards).toEqual([]);
  });

  it.each<[string, string, Options]>([
    ['the screens of the provider', '/', { props: inCode }],
    ['the form on the home page', '/', { props: atHome }],
    [
      'PassflowFlow on a page of its own',
      '/home',
      {
        props: () => ({ signInRequired: false }),
        children: (sdk) => <sdk.PassflowFlow pathPrefix='/auth' redirectUrl='/home' />,
      },
    ],
  ])('a login on the same page ends where it did: %s', async (_, home, options) => {
    await open((options.children ? '/auth' : '') + path, options);
    await finish();
    await logIn();
    await waitFor(() => expect(address()).toBe(end ?? home));
    await wait();
    expect(address()).toBe(end ?? home);
  });

  it.each([
    ['at a hash route', { ...allInApp, sign_in: '/#/signin' }],
    ['on the hosted page', without('sign_in')],
  ])('a form %s asks for the credentials, also after a reload', async (_, screens) => {
    await open(path, { screens });
    await finish();
    expect(await startsMade(page.network)).toEqual([expect.objectContaining({ max_age: '0' })]);
    const left = address();
    expect(left).toContain('prompt=login');
    // Without the start that got no answer.
    sessionStorage.clear();
    await page.reload(left);
    expect(await startsMade(page.network)).toEqual([expect.objectContaining({ max_age: '0' })]);
    await wait();
    expect(starts(page.network)).toHaveLength(1);
  });
});

it('a login form in a router of the app shows after a reload and ends at its redirectUrl', async () => {
  await open('/signin?prompt=login', {
    props: () => ({ signInRequired: false }),
    children: (sdk) => <sdk.SignIn redirectUrl='/home' />,
  });
  await logIn();
  // Without the app's own `navigate` the move is a page load.
  await waitFor(() => expect(page.network.forwards).toEqual(['/home']));
});
