import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendAxiosThroughXhr } from './support/federated-harness';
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

// An app with public pages that lists its screens. Its list holds, and nothing is read when a page of the app loads,
// unless the address comes from a link or from an open sign-in. A form reads the settings as it shows.

type Options = NonNullable<Parameters<typeof openPage>[1]>;
type Sdk = Parameters<NonNullable<Options['props']>>[0];
type Props = NonNullable<Options['props']>;
let page: Page;
const wholeList: Props = ({ passflowScreens }) => ({ signInRequired: false, screens: passflowScreens });
const only =
  (...flows: Array<keyof Sdk['passflowScreens']>): Props =>
  ({ passflowScreens }) => ({
    signInRequired: false,
    screens: Object.fromEntries(flows.map((flow) => [flow, passflowScreens[flow]])),
  });
const open = async (path: string, options: Options) => {
  page = await openPage(path, {
    screens: allInApp,
    children: ({ LoginButton }) => (
      <>
        <p>The app</p>
        <LoginButton />
      </>
    ),
    ...options,
  });
};
const reads = () => page.network.requests.filter(({ path }) => path === '/app/settings');
const deviceIds = () => [localStorage, sessionStorage].flatMap(Object.keys).filter((key) => /passflowDeviceId/i.test(key));
const nothingRead = async () => {
  await wait(200);
  expect(reads()).toEqual([]);
  expect(deviceIds()).toEqual([]);
  expect(page.network.forwards).toEqual([]);
};
const typePassword = async () => {
  await form();
  await userEvent.type(screen.getByLabelText('Email'), 'reader@example.test');
  await userEvent.type(screen.getByLabelText('Password'), 'Str0ngPassword!724');
  await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => page.network.restore());

describe('a page load reads nothing', () => {
  it.each<[string, string, Props]>([
    ['the start of an app that lists every screen', '/', wholeList],
    ['a page of an app that lists every screen', '/notes?id=7', wholeList],
    ['a page of an app that lists only the sign-in', '/notes', only('signIn')],
    ['a page of an app that lists only the invitation', '/notes', only('invitation')],
  ])('%s', async (_, path, props) => {
    await open(path, { props });
    expect(await screen.findByText('The app')).toBeInTheDocument();
    await nothingRead();
    expect(address()).toBe(path);
  });

  it('for a signed-in user', async () => {
    await open('/notes', { props: wholeList, before: storeSession });
    expect(await screen.findByText('The app')).toBeInTheDocument();
    await nothingRead();
  });
});

it.each<[string, Props]>([
  ['every screen', wholeList],
  ['only the sign-in', only('signIn')],
])(
  'the sign-in of an app that lists %s shows its form with no trip to the server, also when loaded again',
  async (_, props) => {
    await open('/signin', { props });
    for (const load of [1, 2, 3]) {
      if (load > 1) await page.reload('/signin');
      await form();
      await wait();
      expect(page.network.forwards).toEqual([]);
      expect(screen.queryByText('The app')).toBeNull();
      expect(address()).toBe('/signin');
    }
  },
);

describe('the list is the whole list', () => {
  it('a flow the server has elsewhere is where the list has it', async () => {
    const screens = { ...allInApp, sign_in: '/enter' };
    await open('/enter', { screens, props: wholeList });
    expect(await screen.findByText('The app')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await form();
    expect(address()).toBe('/signin');
    expect(page.network.forwards).toEqual([]);
  });

  it('a flow it does not list is on the hosted page', async () => {
    await open('/signin', { props: only('signIn') });
    await follow('Sign Up', page.network);
    expect(await startsMade(page.network)).toEqual([expect.objectContaining({ prompt: 'create' })]);
  });

  it('the button of a public page opens its sign-in with no trip to the server', async () => {
    await open('/notes', { props: wholeList });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    await form();
    await wait();
    expect(address()).toBe('/signin');
    expect(page.network.forwards).toEqual([]);
  });
});

describe('an address from a link or from an open sign-in reads the settings', () => {
  const names = ['token', 'invite_token', 'challenge_id', 'parent_challenge_id'];

  it.each(names.flatMap((name) => [`/notes?${name}=t`, `/#/notes?${name}=t`]))('%s', async (path) => {
    await open(path, { props: wholeList, holdSettings: true });
    await waitFor(() => expect(reads()).toHaveLength(1));
    await wait();
    expect(reads()).toHaveLength(1);
    expect(screen.queryByText('The app')).toBeNull();
  });

  it.each([
    ['/set-password?token=t', '/set-password'],
    ['/#/password/reset?token=t', '/#/password/reset'],
  ])('%s opens the screen the server has there', async (path, reset_password) => {
    await open(path, { screens: { ...allInApp, reset_password }, props: only('signIn') });
    expect(await screen.findByText('Reset password')).toBeInTheDocument();
    expect(screen.queryByText('The app')).toBeNull();
    expect(page.network.forwards).toEqual([]);
  });

  it('the sign-in the server has in the app opens for a request, and a password ends in the app', async () => {
    await open('/notes', {
      settings: { pkce_enabled: false },
      props: only('invitation'),
      before: sendAxiosThroughXhr,
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    const [started] = await startsMade(page.network);
    expect(starts(page.network)).toHaveLength(1);
    const answer = `/${answerOf(page.network, started!)}`;
    page.network.endpoints.set('/auth/login', { data: { redirect_url: origin + answer } });

    await page.reload(`/signin${request}`);
    await form();
    expect(screen.queryByText('The app')).toBeNull();
    expect(page.network.forwards).toEqual([]);

    await typePassword();
    await waitFor(() => expect(page.network.forwards).toEqual([origin + answer]));
    await page.reload(answer);
    expect(await screen.findByRole('button', { name: 'federated@example.com' })).toBeInTheDocument();
    expect(screen.getByText('The app')).toBeInTheDocument();
    await waitFor(() => expect(address()).toBe('/notes'));
  });
});

describe('with an empty list', () => {
  it('the settings are read when the page loads', async () => {
    await open('/notes', { props: () => ({ signInRequired: false, screens: {} }) });
    expect(await screen.findByText('The app')).toBeInTheDocument();
    await waitFor(() => expect(reads()).toHaveLength(1));
  });

  it("the server's screens hold", async () => {
    const screens = { ...allInApp, sign_in: '/enter' };
    await open(`/enter${request}`, { screens, props: () => ({ signInRequired: false, screens: {} }) });
    await form();
    expect(screen.queryByText('The app')).toBeNull();
  });
});

it.each(['/notes', `/signin${request}`, '/password/reset?token=t', '/#/invitation?invite_token=t', '/signin?challenge_id=c'])(
  'with no list %s is a page of the app, and nothing is read',
  async (path) => {
    await open(path, { props: () => ({ signInRequired: false }) });
    expect(await screen.findByText('The app')).toBeInTheDocument();
    await nothingRead();
    expect(address()).toBe(path);
  },
);
