import { act, fireEvent, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassflowProvider } from '../passflow-provider';
import { appId, jwt } from './support/federated-harness';
import {
  address,
  allInApp,
  openPage,
  origin,
  type Page,
  passflowUrl,
  request,
  starts,
  storeSession,
} from './support/server-screens';

// What a user sees while the settings of the app are on their way, and when they do not come.

type Options = NonNullable<Parameters<typeof openPage>[1]>;
let page: Page;
/** A page whose settings are held back, on a clock that the test moves. */
const open = async (path: string, options: Options = {}) => {
  page = await openPage(path, {
    screens: allInApp,
    holdSettings: true,
    ...options,
    before: (network, sdk) => {
      options.before?.(network, sdk);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    },
  });
  await pass(0);
};
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const publicApp = () => ({ signInRequired: false, screens: {} });
const loading = () => screen.queryByTestId('session-loading');
const late = () => screen.queryByText('We could not sign you in');
const expectLoading = () => {
  expect(screen.getByText('Checking your session')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('One moment.');
  expect(loading()).toBeInTheDocument();
  expect(late()).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText('The app')).toBeNull();
  expect(page.network.forwards).toEqual([]);
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  page?.network.restore();
});

describe('the loading screen shows', () => {
  it.each<[string, string, Options]>([
    ['a signed-out user on a page that needs a sign-in', '/notes', {}],
    ['a signed-out user at the sign-in', '/signin', {}],
    ['a signed-out user at the sign-in of an app with public pages', '/signin', { props: publicApp }],
    ['a signed-in user at the sign-in', '/signin', { before: storeSession }],
    ['a signed-in user at a new password', '/password/reset?token=t', { before: storeSession }],
  ])('to %s', async (_, path, options) => {
    await open(path, options);
    expectLoading();
    expect(address()).toBe(path);
  });
});

describe('the app shows at once', () => {
  it.each<[string, Options]>([
    ['on a public page', { props: publicApp }],
    ['to a signed-in user', { before: storeSession }],
  ])('%s, and stays without the settings', async (_, options) => {
    await open('/notes', options);
    for (const ms of [0, 11_000]) {
      await pass(ms);
      expect(screen.getByText('The app')).toBeInTheDocument();
      expect(loading()).toBeNull();
      expect(late()).toBeNull();
    }
  });
});

describe('an address of a link or of an open sign-in waits for the settings', () => {
  const people: Array<[string, Options]> = [
    ['a signed-in user', { before: storeSession }],
    ['an app with public pages', { props: publicApp }],
  ];
  const names = ['token', 'invite_token', 'challenge_id', 'parent_challenge_id'];
  const places = names.flatMap((name) => [`/notes?${name}=t`, `/#/notes?${name}=t`]);
  const invite = jwt({ type: 'invite', tenant_name: 'My Workspace' });
  const newPassword = 'Reset password';

  describe.each(people)('%s', (_, options) => {
    it.each(places)('%s', async (path) => {
      await open(path, options);
      for (const ms of [0, 5_000]) {
        await pass(ms);
        expectLoading();
        expect(address()).toBe(path);
      }
    });

    it.each([
      [`/app/invitation?invite_token=${invite}`, { base_url: `${origin}/app` }, /join My Workspace/],
      ['/set-password?token=t', { reset_password: '/set-password' }, newPassword],
      ['/#/password/reset?token=t', { reset_password: '/#/password/reset' }, newPassword],
    ])('%s then opens the screen the server has there', async (path, screens, title) => {
      await open(path, { ...options, screens: { ...allInApp, ...screens } });
      expectLoading();
      await page.release();
      vi.useRealTimers();
      expect(await screen.findByText(title)).toBeInTheDocument();
      expect(screen.queryByText('The app')).toBeNull();
      expect(page.network.forwards).toEqual([]);
    });

    it.each(['/notes?id=7', '/notes?page=token', '/notes#token', '/#/notes?id=7'])('%s shows the app at once', async (path) => {
      await open(path, options);
      expect(screen.getByText('The app')).toBeInTheDocument();
      expect(loading()).toBeNull();
    });
  });
});

it('nothing shows before hydration', () => {
  expect(
    renderToString(
      <PassflowProvider appId={appId} url={passflowUrl}>
        <p>The app</p>
      </PassflowProvider>,
    ),
  ).toBe('');
});

describe('with no answer', () => {
  it.each<[string, Options, () => void]>([
    [
      'with public pages and a list of its own the app shows',
      { props: ({ passflowScreens }) => ({ signInRequired: false, screens: passflowScreens }) },
      () => {
        expect(screen.getByText('The app')).toBeInTheDocument();
        expect(late()).toBeNull();
      },
    ],
    [
      'where every page needs a sign-in the page says so',
      { props: ({ passflowScreens }) => ({ screens: passflowScreens }) },
      () => {
        expect(late()).toBeInTheDocument();
        expect(screen.queryByText('The app')).toBeNull();
      },
    ],
  ])("after 10 seconds, at a page of the app with a token of the app's own, %s", async (_, options, expectEnd) => {
    await open('/notes?token=own', options);
    await pass(9_900);
    expectLoading();
    await pass(200);
    expectEnd();
    expect(loading()).toBeNull();
    expect(address()).toBe('/notes?token=own');
    expect(page.network.forwards).toEqual([]);
  });

  it.each(['/notes', '/signin'])('%s says so after 10 seconds, and the button loads the page again', async (path) => {
    await open(path);
    await pass(9_900);
    expectLoading();
    await pass(200);
    expect(late()).toBeInTheDocument();
    expect(loading()).toBeNull();
    expect(page.network.reloads).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(page.network.reloads).toBe(1);
  });

  it('a late answer still goes on to the server', async () => {
    await open('/notes');
    await pass(11_000);
    expect(late()).toBeInTheDocument();
    await page.release();
    vi.useRealTimers();
    await vi.waitFor(() => expect(starts(page.network)).toHaveLength(1));
    expect(address()).toBe('/signin');
    expect(late()).toBeNull();
  });

  it('a late answer still goes on to the form', async () => {
    await open(`/signin${request}`);
    await pass(11_000);
    expect(late()).toBeInTheDocument();
    await page.release();
    vi.useRealTimers();
    expect(await screen.findByRole('button', { name: 'Sign In' })).toBeInTheDocument();
    expect(late()).toBeNull();
  });
});

it('an answer in time is not followed by the late screen', async () => {
  await open(`/signin${request}`);
  await pass(5_000);
  await page.release();
  await pass(11_000);
  expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument();
  expect(loading()).toBeNull();
  expect(late()).toBeNull();
});
