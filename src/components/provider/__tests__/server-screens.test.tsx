import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appId, jwt } from './support/federated-harness';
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
  setupText,
  starts,
  startsMade,
  storeSession,
  wait,
  without,
} from './support/server-screens';

// The app passes only the server's address and its own id. The settings say where each screen is.

const askedPage = 'passflow_return_to';
let page: Page;
const open = async (...args: Parameters<typeof openPage>) => {
  page = await openPage(...args);
};
/** Where the browser was sent, once it was. */
const sentTo = async () => {
  await waitFor(() => expect(page.network.forwards).not.toEqual([]));
  await wait();
  return page.network.forwards;
};
const theApp = () => screen.findByText('The app');
const reads = () => page.network.requests.filter(({ path }) => path === '/app/settings');

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => page.network.restore());

describe.each([
  ['no key', undefined],
  ['a null key', null],
])('an older server, %s', (_, screens) => {
  it('sends a signed-out user to the hosted sign-in from the page itself', async () => {
    await open('/notes', { screens });
    expect(await startsMade(page.network)).toEqual([expect.objectContaining({ client_id: appId, redirect_uri: `${origin}/` })]);
    expect(address()).toBe('/notes');
    expect(sessionStorage.getItem(askedPage)).toBe('/notes');
  });

  it('has the listed sign-in in the app, with no trip to the server', async () => {
    await open('/notes', { screens, props: ({ passflowScreens }) => ({ screens: passflowScreens }) });
    await form();
    expect(address()).toBe('/signin');
    expect(page.network.forwards).toEqual([]);
  });

  it.each([
    ['/password/reset?token=t', `${passflowUrl}/web/password/reset?token=t&appId=${appId}`],
    ['/invitation?invite_token=t', `${passflowUrl}/web/invitation?invite_token=t&appId=${appId}`],
  ])('forwards %s', async (path, target) => {
    await open(path, { screens });
    expect(await sentTo()).toEqual([target]);
  });
});

describe('settings that cannot be read', () => {
  it('open the listed sign-in, which says so, with no trip to the server', async () => {
    await open('/notes', { status: 500, props: ({ passflowScreens }) => ({ screens: passflowScreens }) });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(address()).toBe('/signin');
    expect(page.network.forwards).toEqual([]);
  });

  it('do not open a form of the app when it lists none', async () => {
    await open('/notes', { status: 500 });
    await waitFor(() => expect(screen.queryByTestId('session-loading')).toBeNull());
    await wait();
    expect(screen.queryByRole('button', { name: 'Sign In' })).toBeNull();
    expect(screen.queryByText('The app')).toBeNull();
    expect(address()).toBe('/notes');
  });
});

describe('before the settings are there', () => {
  it('a page that needs a sign-in shows the loading screen', async () => {
    await open('/notes', { screens: allInApp, holdSettings: true });
    expect(screen.getByTestId('session-loading')).toBeInTheDocument();
    expect(address()).toBe('/notes');
    expect(page.network.forwards).toEqual([]);
    await page.release();
    expect(await startsMade(page.network)).toHaveLength(1);
    expect(address()).toBe('/signin');
  });

  it('they are read once, also when the sign-in goes to the server', async () => {
    await open('/notes', { screens: allInApp });
    await startsMade(page.network);
    await wait();
    expect(starts(page.network)).toHaveLength(1);
    expect(reads()).toHaveLength(1);
  });

  it('an app with public pages shows at once, except at the address of a screen', async () => {
    const props = () => ({ signInRequired: false, screens: {} });
    await open('/notes', { screens: allInApp, holdSettings: true, props });
    expect(screen.getByText('The app')).toBeInTheDocument();
    page.network.restore();
    await open(`/signin${request}`, { screens: allInApp, holdSettings: true, props });
    expect(screen.queryByText('The app')).toBeNull();
    await page.release();
    await form();
  });
});

describe('an app with pages of its own', () => {
  it.each(['/', '/signin', '/signup', '/notes', '/invitation?invite_token=t'])(
    'has %s for itself, and nothing is read',
    async (path) => {
      await open(path, { screens: allInApp, props: () => ({ signInRequired: false }) });
      expect(await theApp()).toBeInTheDocument();
      await wait();
      expect(address()).toBe(path);
      expect(page.network.forwards).toEqual([]);
      expect(page.network.requests).toEqual([]);
    },
  );

  it("takes the server's list with an empty list of its own", async () => {
    await open(`/signin${request}`, { screens: allInApp, props: () => ({ signInRequired: false, screens: {} }) });
    await form();
    expect(screen.queryByText('The app')).toBeNull();
  });

  it('keeps its other pages with an empty list', async () => {
    await open('/notes', { screens: allInApp, props: () => ({ signInRequired: false, screens: {} }) });
    expect(await theApp()).toBeInTheDocument();
    await waitFor(() => expect(reads()).toHaveLength(1));
    await wait();
    expect(address()).toBe('/notes');
    expect(page.network.forwards).toEqual([]);
  });
});

const invite = jwt({ type: 'invite', tenant_name: 'My Workspace' });
/** Per key: an address of the flow, what shows it is in the app, and where it goes without the path. */
const perKey = [
  ['sign_in', `/signin${request}`, 'Sign In to your account', `${passflowUrl}/web`],
  ['sign_up', `/signup${request}`, 'Create your account', `${passflowUrl}/web/signup`],
  ['forgot_password', `/forgot-password${request}`, 'Forgot password?', `${passflowUrl}/web/forgot-password`],
  ['reset_password', '/password/reset?token=t', 'Reset password', `${passflowUrl}/web/password/reset`],
  ['recovery', `/recovery${request}`, 'Get back into your account', `${passflowUrl}/web/recovery`],
  ['invitation', `/invitation?invite_token=${invite}`, /join My Workspace/, `${passflowUrl}/web/invitation`],
] as const;

describe.each(perKey)('%s', (key, path, title, hosted) => {
  it('with a path is in the app', async () => {
    await open(path, { screens: allInApp });
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(page.network.forwards).toEqual([]);
  });

  it('without a path is on the hosted page', async () => {
    await open(path, { screens: without(key) });
    expect((await sentTo()).map((href) => parts(href).page)).toEqual([hosted]);
    expect(screen.queryByText(title)).toBeNull();
  });

  it('without a path and with no hosted login says so and stays', async () => {
    await open(path, { screens: { ...without(key), hosted_login: false } });
    expect(await screen.findByText(setupText)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(page.network.forwards).toEqual([]);
    const flow = {
      sign_in: 'signIn',
      sign_up: 'signUp',
      forgot_password: 'forgotPassword',
      reset_password: 'resetPassword',
      invitation: 'invitation',
      recovery: 'accountRecovery',
    }[key];
    const named = expect.stringMatching(new RegExp(`${flow}[^]*screens`));
    await waitFor(() => expect(console.error).toHaveBeenCalledWith(named));
  });
});

describe('the link to the recovery on the sign-in', () => {
  const name = 'I have trouble signing in';
  const settings = { recovery: { methods: ['email_code'] } };

  it('opens it in the app and keeps the request', async () => {
    await open(`/signin${request}`, { screens: allInApp, settings });
    expect(await follow(name, page.network)).toBeUndefined();
    expect(address()).toBe(`/recovery${request}`);
  });

  it.each([
    ['the server offers no way', { screens: allInApp, settings: { recovery: { methods: [] } } }],
    [
      'the server offers only a way this version does not know',
      { screens: allInApp, settings: { recovery: { methods: ['carrier_pigeon'] } } },
    ],
    ['the server does not know it', { screens: allInApp }],
    ['it has no page', { screens: { ...without('recovery'), hosted_login: false }, settings }],
    [
      'the app turned it off',
      { screens: allInApp, settings, props: () => ({ screens: { accountRecovery: 'disabled' as const } }) },
    ],
  ])('is not there when %s', async (_, options) => {
    await open(`/signin${request}`, options);
    await form();
    expect(screen.queryByRole('link', { name })).toBeNull();
  });
});

describe('push_approval', () => {
  const props = () => ({ signInRequired: false, screens: {} });

  it('with a path is in the app', async () => {
    await open('/push-approval?challenge_id=c', { screens: allInApp, props });
    expect(await screen.findByText('Sign-in request')).toBeInTheDocument();
  });

  it.each([true, false])('without a path is a page of the app, hosted login %s', async (hosted_login) => {
    await open('/push-approval?challenge_id=c', { screens: { ...without('push_approval'), hosted_login }, props });
    expect(await theApp()).toBeInTheDocument();
    await wait();
    expect(page.network.forwards).toEqual([]);
  });
});

it('without base_url the paths are on this page', async () => {
  await open(`/signin${request}`, { screens: without('base_url') });
  await form();
  expect(page.network.forwards).toEqual([]);
});

describe('a flow with no page', () => {
  const off = { hosted_login: false };

  it('stops a page that needs a sign-in', async () => {
    await open('/notes', { screens: { ...without('sign_in'), ...off } });
    expect(await screen.findByText(setupText)).toBeInTheDocument();
    expect(screen.queryByText('The app')).toBeNull();
    expect(page.network.forwards).toEqual([]);
    await waitFor(() => expect(console.error).toHaveBeenCalledWith(expect.stringContaining('signIn')));
  });

  it.each([
    ['sign_up', 'Sign Up'],
    ['forgot_password', 'Forgot Password?'],
  ] as const)('%s: the sign-in has no link to it', async (key, name) => {
    await open(`/signin${request}`, { screens: { ...without(key), ...off } });
    await form();
    expect(screen.queryByRole('link', { name })).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('a signed-in user still gets the app', async () => {
    await open('/notes', { screens: off, before: storeSession });
    expect(await theApp()).toBeInTheDocument();
    await waitFor(() => expect(reads()).toHaveLength(1));
    await wait();
    expect(screen.getByText('The app')).toBeInTheDocument();
  });

  it('a screen of the app has the flow all the same', async () => {
    await open('/signin', { screens: off, props: ({ passflowScreens }) => ({ screens: passflowScreens }) });
    await form();
    expect(screen.queryByText(setupText)).toBeNull();
  });
});

describe("the app's list wins", () => {
  it('a hosted sign-in although the server has it in the app', async () => {
    await open(`/signin${request}`, { screens: allInApp, props: () => ({ screens: { signIn: 'redirect' } }) });
    expect((await sentTo()).map(parts)).toEqual([{ page: `${passflowUrl}/web`, query: openQuery }]);
  });

  it('a hosted sign-in gets the refusal of an address that needs its company login, without the text of the address', async () => {
    const refused = `${request}&error=error.company.login_required&message=Server+text&connection_id=conn-1`;
    await open(`/signin${refused}`, { screens: allInApp, props: () => ({ screens: { signIn: 'redirect' } }) });
    const query = { ...openQuery, error: 'error.company.login_required', connection_id: 'conn-1' };
    expect((await sentTo()).map(parts)).toEqual([{ page: `${passflowUrl}/web`, query }]);
  });

  it('a disabled sign-up has no link, and the others stay as the server has them', async () => {
    await open(`/signin${request}`, { screens: allInApp, props: () => ({ screens: { signUp: 'disabled' } }) });
    await form();
    expect(screen.queryByRole('link', { name: 'Sign Up' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Forgot Password?' })).toBeInTheDocument();
  });

  it("its own component is at the server's address", async () => {
    await open(`/enter${request}`, {
      screens: { ...allInApp, sign_in: '/enter' },
      props: () => ({ screens: { signIn: { component: () => <p>My sign-in</p> } } }),
    });
    expect(await screen.findByText('My sign-in')).toBeInTheDocument();
  });
});

describe('base_url', () => {
  it('with a path has the screens under it, and links between them', async () => {
    await open(`/app/signin${request}`, { screens: { ...allInApp, base_url: `${origin}/app` } });
    await form();
    expect(await follow('Sign Up', page.network)).toBeUndefined();
    await waitFor(() => expect(address()).toBe(`/app/signup${request}`));
  });

  it('on another origin has the same paths here', async () => {
    await open('/app/notes', { screens: { ...allInApp, base_url: 'https://x.example/app' } });
    await form();
    await wait();
    expect(address()).toBe('/app/signin');
    expect(page.network.forwards).toEqual([]);
  });
});

describe('a path with a hash', () => {
  const screens = { ...allInApp, reset_password: '/#/password/reset' };

  it.each(['/#/password/reset?token=t', '/?token=t#/password/reset'])(
    '%s opens the plain address in the same page',
    async (path) => {
      await open(path, { screens });
      expect(await screen.findByText('Reset password')).toBeInTheDocument();
      await waitFor(() => expect(address()).toBe('/password/reset?token=t'));
      expect(page.network.forwards).toEqual([]);
    },
  );

  it('for the invitation reads the token in the fragment', async () => {
    await open(`/#/invitation?invite_token=${invite}`, { screens: { ...allInApp, invitation: '/#/invitation' } });
    expect(await screen.findByText(/join My Workspace/)).toBeInTheDocument();
    await waitFor(() => expect(new URLSearchParams(location.search).get('invite_token')).toBe(invite));
    expect(page.network.forwards).toEqual([]);
  });

  it.each(['', '/app'])('for a forgotten password keeps the request, with no page load, in an app at "%s"', async (at) => {
    const query = `${request}&default_method=email_or_username`;
    await open(`${at}/${query}#/forgot-password`, {
      screens: { ...allInApp, base_url: origin + at, forgot_password: '/#/forgot-password' },
    });
    expect(await screen.findByText('Forgot password?')).toBeInTheDocument();
    expect(page.network.forwards).toEqual([]);
    expect(location.pathname).toMatch(/\/forgot-password$/);
    expect(Object.fromEntries(new URLSearchParams(location.search))).toMatchObject(openQuery);
    expect(location.hash).toBe('');
  });

  it('for a forgotten password opens from the sign-in of the app in the same page', async () => {
    await open(`/signin${request}`, { screens: { ...allInApp, forgot_password: '/#/forgot-password' } });
    expect(await follow('Forgot Password?', page.network)).toBeUndefined();
    expect(await screen.findByText('Forgot password?')).toBeInTheDocument();
    expect(Object.fromEntries(new URLSearchParams(location.search))).toMatchObject(openQuery);
    expect(page.network.forwards).toEqual([]);
  });

  it('is not heard when only the fragment changes later', async () => {
    await open('/notes', { screens, before: storeSession });
    await theApp();
    await waitFor(() => expect(reads()).toHaveLength(1));
    await act(async () => {
      history.pushState(null, '', '/notes#/password/reset?token=t');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await wait();
    expect(screen.getByText('The app')).toBeInTheDocument();
    expect(address()).toBe('/notes#/password/reset?token=t');
  });
});
