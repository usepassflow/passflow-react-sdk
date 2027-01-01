import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appId, jwt, type Network, writeOidcSlot } from './support/federated-harness';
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

type Sdk = Parameters<NonNullable<NonNullable<Parameters<typeof openPage>[1]>['children']>>[0];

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

describe('a page for a person who cannot log in, at an address the app chose', () => {
  const live = ({ endpoints }: Network) => {
    endpoints.set('/auth/session/exchange', { data: { redirect_url: 'https://rp.example.com/cb?code=c' } });
    endpoints.set('/oidc/requests/parent-1', { data: {}, status: 404 });
  };
  const exchanges = () => page.network.requests.filter(({ path }) => path === '/auth/session/exchange');
  const none = async () => {
    await wait();
    expect(exchanges()).toEqual([]);
    expect(page.network.forwards).toEqual([]);
  };
  const inCode = (sdk: Sdk) => ({
    screens: {
      ...sdk.passflowScreens,
      accountRecovery: { component: sdk.AccountRecovery, route: '/get-back' },
      resetPassword: { component: sdk.ResetPassword, route: '/new-password' },
    },
  });

  it.each([
    ['at its route', `/get-back${request}`, { screens: allInApp, props: inCode }],
    [
      'at /recovery under a path',
      `/app/recovery${request}`,
      { screens: { ...allInApp, base_url: `${origin}/app` }, props: () => ({ screens: {} }) },
    ],
  ])('the recovery %s starts no exchange, nor does the login form after it', async (_where, path, options) => {
    await open(path, { ...options, before: live });
    await screen.findByText('Get back into your account');
    await none();
    await userEvent.click(await screen.findByRole('button', { name: 'Back to login' }));
    await form();
    await none();
  });

  it('the password reset at its route starts no exchange', async () => {
    await open(`/new-password${request}&token=t`, { screens: allInApp, props: inCode, before: live });
    await screen.findByLabelText('New password');
    await none();
  });

  it('a login form at the default path of the password reset still exchanges', async () => {
    const props = (sdk: Sdk) => {
      const { screens } = inCode(sdk);
      return { screens: { ...screens, signIn: { component: sdk.SignIn, route: '/password/reset' } } };
    };
    await open(`/password/reset${request}`, { screens: allInApp, props, before: live });
    await waitFor(() => expect(exchanges()).toHaveLength(1));
  });

  it('the login form still exchanges', async () => {
    await open(`/signin${request}`, { screens: allInApp, props: inCode, before: live });
    await waitFor(() => expect(exchanges()).toHaveLength(1));
  });
});

describe('the recovery on the hosted page', () => {
  const settings = { recovery: { methods: ['email_code'] } };
  const screens = without('recovery');
  const link = '#recovery_token=AB%2B1&user_id=u1';

  it('the link of the sign-in takes only the open request along', async () => {
    await open(`/signin${request}${more}`, { screens, settings });
    const href = await follow('I have trouble signing in', page.network);
    expect(parts(href)).toEqual({ page: `${passflowUrl}/web/recovery`, query: openQuery });
  });

  it.each([
    ['in the fragment', `/recovery${request}${more}${link}`],
    ['in the query', `/recovery${request}&recovery_token=AB%2B1&user_id=u1`],
  ])("the administrator's token %s goes along in the fragment only", async (_, path) => {
    await open(path, { screens });
    expect(await sentTo()).toEqual([{ page: `${passflowUrl}/web/recovery`, query: openQuery }]);
    expect(new URL(page.network.forwards[0] ?? '').hash).toBe(link);
  });

  it('also for a signed-in user', async () => {
    await open(`/recovery${link}`, { screens, before: storeSession });
    await sentTo();
    expect(page.network.forwards).toEqual([`${passflowUrl}/web/recovery?appid=${appId}${link}`]);
  });
});

/** Another person is signed in on the hosted page: an exchange would finish the login as that person. */
const anotherPerson = ({ endpoints }: Network) => {
  endpoints.set('/auth/session/exchange', { data: { redirect_url: 'https://rp.example.com/cb?code=c' } });
  endpoints.set('/oidc/requests/parent-1', { data: {}, status: 404 });
  endpoints.set('/auth/password/change', { data: { status: 'password_changed' } });
};
const exchanges = () => page.network.requests.filter(({ path }) => path === '/auth/session/exchange');
const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));

type Recovery = ReturnType<Sdk['usePassflow']>['recovery'];
let recovery: Recovery | undefined;
const WithRecovery = ({ sdk, children }: { sdk: Sdk; children: ReactNode }) => {
  recovery = sdk.usePassflow().recovery;
  return children;
};
/** From the administrator's link to the way out, with a new password. */
const recoverAndLogIn = async () => {
  await screen.findByText('Enter your recovery token');
  if (!recovery) throw new Error('The page has not read the instance');
  vi.spyOn(recovery, 'verify').mockResolvedValue({ next: 'set_up', expires_in: 600, set_up: ['password'] });
  vi.spyOn(recovery, 'setPassword').mockResolvedValue({ status: 'recovered', set_up: 'password', removed: [] });
  await press('Continue');
  await press('Set a password');
  await userEvent.type(await screen.findByLabelText('New password'), 'N3w-Str0ng!Password');
  await press('Save new password');
  await press('Log in');
};

it('the login form after a recovery in a hash flow starts no exchange, also after a reload', async () => {
  await open(`/${request}#/recovery?recovery_token=AB12&user_id=u1`, {
    screens: allInApp,
    props: () => ({ signInRequired: false }),
    children: (sdk) => (
      <WithRecovery sdk={sdk}>
        <sdk.PassflowFlow routerType='hash' />
      </WithRecovery>
    ),
    before: anotherPerson,
  });
  await recoverAndLogIn();
  await form();
  const left = address();
  expect(left).toBe(`/${request}#/signin?prompt=login`);
  await page.reload(left);
  await form();
  await wait();
  expect(exchanges()).toEqual([]);
  expect(page.network.forwards).toEqual([]);
  await page.reload(left.replace('?prompt=login', ''));
  await waitFor(() => expect(exchanges()).toHaveLength(1));
});

describe('an emailed login link, opened where another person is signed in', () => {
  const link = `?app_id=${appId}&challenge_id=link-1&otp=123456`;
  const parent = '&parent_challenge_id=parent-1';
  const info = '/auth/passwordless/approval/info';
  const own = 'https://rp.example.com/cb?code=own';
  const openLink = (path: string, answer: { data: unknown; status?: number }, options = {}) =>
    open(path, {
      screens: allInApp,
      ...options,
      before: (network) => {
        anotherPerson(network);
        network.endpoints.set('/auth/passwordless/complete', answer);
        network.endpoints.set(info, new Promise(() => undefined));
      },
    });
  const hashFlow = {
    props: () => ({ signInRequired: false }),
    children: (sdk: Sdk) => <sdk.PassflowFlow routerType='hash' />,
  };

  it.each([
    ['in the app', `/signin${link}${parent}`, {}],
    ['in a hash flow', `/${request}#/verify-challenge-otp${link}`, hashFlow],
  ])('%s ends the login of its own person', async (_where, path, options) => {
    await openLink(path, { data: { redirect_url: own } }, options);
    await waitFor(() => expect(page.network.forwards).not.toEqual([]));
    await wait();
    expect(page.network.forwards).toEqual([own]);
    expect(exchanges()).toEqual([]);
  });

  it('with flow=approval asks its own person', async () => {
    await openLink(`/signin${link}${parent}&flow=approval`, { data: {} });
    await waitFor(() => expect(page.network.requests.map(({ path }) => path)).toContain(info));
    await wait();
    expect(page.network.forwards).toEqual([]);
    expect(exchanges()).toEqual([]);
  });

  it('when it has expired, its way out opens the form', async () => {
    const error = { id: 'error.auth.challenge.expired', message: 'x', status: 400 };
    await openLink(`/signin${link}${parent}`, { status: 400, data: { error } });
    await press('Go back');
    const [left] = await sentTo();
    expect(left).toEqual({
      page: `${origin}/signin`,
      query: { app_id: appId, parent_challenge_id: 'parent-1', prompt: 'login' },
    });
    await page.reload(page.network.forwards[0]);
    await form();
    await wait();
    expect(exchanges()).toEqual([]);
    expect(page.network.forwards).toEqual([]);
  });
});

describe.each([
  ['an emailed login link', '/signin', 'challenge_id=link-1&otp=123456', '/auth/passwordless/complete'],
  ['a password reset', '/password/reset', `token=${jwt({ type: 'reset' })}`, '/auth/password/change'],
])('%s whose account has a second factor', (_name, path, query, answeredBy) => {
  const own = 'https://rp.example.com/cb?code=own';
  const toSecondFactor = async (parent = '&parent_challenge_id=parent-1') => {
    await open(`${path}?app_id=${appId}&${query}${parent}`, {
      screens: allInApp,
      before: (network) => {
        anotherPerson(network);
        const owed = { requires_2fa: true, tfa_token: jwt({ type: 'tfa' }), challenge_id: 'factor-1', totp_digits: 6 };
        network.endpoints.set(answeredBy, { data: owed });
        network.endpoints.set('/auth/2fa/enrollment', { data: { enrollment: 'verify', totp_digits: 6 } });
        network.endpoints.set('/v2/auth/2fa/challenge', {
          data: { challenge_id: 'factor-2', method: 'totp', suggested_method: 'totp', alternative_methods: [], totp_digits: 6 },
        });
        network.endpoints.set('/auth/2fa/verify', { data: { redirect_url: own } });
      },
    });
    if (path === '/password/reset') {
      await userEvent.type(await screen.findByLabelText('New password'), 'N3w-Str0ng!Password');
      await press('Save new password');
    }
    await waitFor(() => expect(window.location.pathname).toBe('/two-factor-verify'));
  };

  it.each([false, true])('ends the login with that factor, also after a reload (%s)', async (reloads) => {
    await toSecondFactor();
    if (reloads) await page.reload();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Verification code' }), '123456');
    await waitFor(() => expect(page.network.forwards).toEqual([own]));
    expect(exchanges()).toEqual([]);
  });

  it('with no request has nothing added to its address', async () => {
    await toSecondFactor('');
    expect(window.location.search).toBe(`?app_id=${appId}`);
  });
});

it.each(['/recovery', '/password/reset'])('%s with settings that cannot be read: its way out opens the form', async (path) => {
  await open(path + request, {
    status: 500,
    props: () => ({ signInRequired: false }),
    children: ({ PassflowFlow }) => <PassflowFlow />,
    before: anotherPerson,
  });
  await press('Go back');
  const [left] = await sentTo();
  expect(left).toEqual({ page: `${origin}/signin`, query: { ...openQuery, prompt: 'login' } });
  await page.reload(page.network.forwards[0]);
  await wait();
  expect(exchanges()).toEqual([]);
  expect(page.network.forwards).toEqual([]);
});

describe('the way out of a page in the app, with the login form on the hosted page', () => {
  const inApp = { screens: without('sign_in'), props: () => ({ screens: {} }), before: anotherPerson };
  const loadHostedPage = (search: string, path = '/web/signin') =>
    page.reload(path + search, {
      props: () => ({ url: origin, hostedSession: true }),
      children: (sdk) => <HostedPage sdk={sdk} />,
    });
  const expectHostedForm = async () => {
    expect(await sentTo()).toEqual([{ page: `${passflowUrl}/web`, query: { ...openQuery, prompt: 'login' } }]);
    expect(exchanges()).toEqual([]);
    await loadHostedPage(new URL(page.network.forwards[0] ?? '').search);
    await form();
    await wait();
    expect(exchanges()).toEqual([]);
    expect(page.network.forwards).toEqual([]);
  };

  it('"Back to login" of the recovery opens the form there, and no live session finishes the login', async () => {
    await open(`/recovery${request}`, inApp);
    await press('Back to login');
    await expectHostedForm();
    // Without prompt=login the same page load ends the request with that session.
    await loadHostedPage(request);
    await waitFor(() => expect(exchanges()).toHaveLength(1));
  });

  it('so does "Log in" after the recovery', async () => {
    await open(`/recovery${request}#recovery_token=AB12&user_id=u1`, {
      ...inApp,
      props: (sdk) => ({
        screens: {
          accountRecovery: {
            component: () => (
              <WithRecovery sdk={sdk}>
                <sdk.AccountRecovery signInPath='/signin' />
              </WithRecovery>
            ),
          },
          signIn: 'redirect',
        },
      }),
    });
    await recoverAndLogIn();
    await expectHostedForm();
  });

  it('so does "Log in" after a password reset', async () => {
    const token = jwt({ type: 'reset' });
    await open(`/password/reset${request}&token=${token}`, inApp);
    await userEvent.type(await screen.findByLabelText('New password'), 'N3w-Str0ng!Password');
    await press('Save new password');
    await press('Log in');
    await expectHostedForm();
  });

  it.each([
    ['Sign Up', '/web/signup', {}],
    ['Forgot Password?', '/web/forgot-password', { ...method, ...home }],
  ])('"%s" on the login form of the app keeps what the way out asked for', async (name, to, added) => {
    await open(`/signin${request}&prompt=login`, { ...inApp, screens: without('sign_up', 'forgot_password') });
    const href = (await follow(name, page.network)) ?? '';
    expect(parts(href)).toEqual({ page: passflowUrl + to, query: { ...openQuery, prompt: 'login', ...added } });
    await loadHostedPage(new URL(href).search, to);
    await screen.findByText('Settings read');
    await waitFor(() => expect(document.querySelector('input')).not.toBeNull());
    await wait();
    expect(exchanges()).toEqual([]);
    expect(page.network.forwards).toEqual([]);
    await loadHostedPage(request, to);
    await waitFor(() => expect(exchanges()).toHaveLength(1));
  });

  it('an ordinary move to the login form there does not ask for the form', async () => {
    await open(`/signup${request}`, { ...inApp, before: undefined });
    await follow('Sign In', page.network);
    expect(await sentTo()).toEqual([{ page: `${passflowUrl}/web`, query: openQuery }]);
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

const HostedPage = ({ sdk }: { sdk: Sdk }) => (
  <>
    <sdk.PassflowFlow pathPrefix='/web' />
    {sdk.useAppSettings().appSettings && <p>Settings read</p>}
  </>
);

describe('on the hosted page', () => {
  const app = 'https://x.example/app';
  const hosted = async (path: string, screens: Record<string, unknown> | undefined, settings = {}) => {
    await open(path, {
      screens: screens && { ...screens, base_url: app },
      settings: { pkce_enabled: false, ...settings },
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

  it.each([
    ['goes to the app where the server has it there', signInIsHosted, `${app}/recovery`],
    ['stays where it is hosted', without('sign_in', 'recovery'), `${origin}/web/recovery`],
  ])('the link to the recovery %s', async (_, screens, target) => {
    await hosted(`/web/signin${request}`, screens, { recovery: { methods: ['email_code'] } });
    const href = await follow('I have trouble signing in', page.network);
    expect(parts(href ?? window.location.href)).toEqual({ page: target, query: openQuery });
  });

  describe('the recovery', () => {
    type Recovery = ReturnType<Sdk['usePassflow']>['recovery'];
    let recovery: Recovery;
    const Watched = ({ sdk }: { sdk: Sdk }) => {
      recovery = sdk.usePassflow().recovery;
      return <HostedPage sdk={sdk} />;
    };
    const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));
    const openRecovery = async (base_url: string) => {
      await open(`/web/recovery${request}#recovery_token=AB12&user_id=u1`, {
        screens: { ...allInApp, base_url },
        settings: { pkce_enabled: false },
        props: () => ({ url: origin, hostedSession: true }),
        children: (sdk) => <Watched sdk={sdk} />,
        before: ({ endpoints }) => {
          // A live session of the hosted page: an exchange would finish the login.
          endpoints.set('/auth/session/exchange', { data: { redirect_url: 'https://rp.example.com/cb?code=c' } });
          endpoints.set('/oidc/requests/parent-1', { data: {}, status: 404 });
        },
      });
      await screen.findByText('Enter your recovery token');
    };
    const setUp = async (...set_up: ('passkey' | 'password')[]) => {
      vi.spyOn(recovery, 'verify').mockResolvedValue({ next: 'set_up', expires_in: 600, set_up });
      await press('Continue');
      await screen.findByText('Set up a new login');
    };
    const finish = async (set_up: 'passkey' | 'password') => {
      const result = { status: 'recovered' as const, set_up, removed: [] };
      if (set_up === 'passkey') {
        vi.spyOn(recovery, 'addPasskey').mockResolvedValue(result);
        await press('Create a passkey');
      } else {
        vi.spyOn(recovery, 'setPassword').mockResolvedValue(result);
        await press('Set a password');
        await userEvent.type(await screen.findByLabelText('New password'), 'N3w-Str0ng!Password');
        await press('Save new password');
      }
      await screen.findByText('Your new login is ready');
    };
    const warning = /This passkey works on this login page/;
    const formQuery = { ...openQuery, prompt: 'login' };
    const exchanges = () => page.network.requests.filter(({ path }) => path === '/auth/session/exchange');
    /** The hosted page's own login form, with the open request and no login by itself. */
    const expectOwnForm = async () => {
      await form();
      await wait();
      expect(address()).toBe(`/web/signin${request}&prompt=login`);
      expect(page.network.forwards).toEqual([]);
      expect(exchanges()).toEqual([]);
    };

    /** The page load the browser was sent to: the form of the app, with the live session of the hosted page still there. */
    const expectFormOfTheApp = async () => {
      const { search } = new URL(page.network.forwards[0] ?? '');
      const inApp = { props: () => ({ url: origin, screens: {} }) };
      await page.reload(`/app/signin${search}`, inApp);
      await form();
      await wait();
      expect(page.network.forwards).toEqual([]);
      expect(exchanges()).toEqual([]);
      // Without prompt=login the same page load ends the request with that session.
      await page.reload(`/app/signin${request}`, inApp);
      await waitFor(() => expect(exchanges()).toHaveLength(1));
    };

    it('sets up only a password for a login form on another domain, and "Log in" opens that form', async () => {
      await openRecovery(app);
      await setUp('passkey', 'password');
      expect(screen.queryByRole('button', { name: 'Create a passkey' })).toBeNull();
      await finish('password');
      await press('Log in');
      expect(await sentTo()).toEqual([{ page: `${app}/signin`, query: formQuery }]);
      expect(exchanges()).toEqual([]);
      await expectFormOfTheApp();
    });

    it('warns about a passkey where no password can be set, and "Log in" opens the form of this page', async () => {
      await openRecovery(app);
      await setUp('passkey');
      expect(screen.getByText(warning)).toBeVisible();
      await finish('passkey');
      await press('Log in');
      await expectOwnForm();
    });

    it.each([
      ['an old login may still work', ['error.recovery.incomplete'], 'Your new login is saved'],
      [
        'the finish got no answer',
        ['error.service.unavailable', 'error.recovery.session.ended'],
        "We can't tell if your new login was saved",
      ],
    ])('"Log in" opens the form of this page after a passkey when %s', async (_name, refusals, title) => {
      await openRecovery(app);
      await setUp('passkey');
      const add = vi.spyOn(recovery, 'addPasskey');
      for (const id of refusals) {
        add.mockRejectedValueOnce(Object.assign(new Error('x'), { id, status: 503 }));
        await press('Create a passkey');
      }
      await screen.findByText(title);
      await press('Log in');
      await expectOwnForm();
    });

    it("leaves for the app's form when nothing was set up", async () => {
      await openRecovery(app);
      await setUp('passkey');
      await press('Cancel');
      expect(await sentTo()).toEqual([{ page: `${app}/signin`, query: formQuery }]);
    });

    it('offers both, with the passkey first, when the form takes the passkey too', async () => {
      await openRecovery(origin);
      await setUp('passkey', 'password');
      expect(screen.getByRole('button', { name: 'Set a password' })).toBeVisible();
      expect(screen.queryByText(warning)).toBeNull();
      await finish('passkey');
      await press('Log in');
      expect(await sentTo()).toEqual([{ page: `${origin}/signin`, query: formQuery }]);
    });
  });

  it('the link to a forgotten password at a hash route has the query before the hash', async () => {
    await hosted(`/web/signin${request}`, { ...signInIsHosted, forgot_password: '/#/forgot-password' });
    const href = await follow('Forgot Password?', page.network);
    expect(parts(href)).toEqual({ page: `${app}/`, query: { ...openQuery, ...method } });
    expect(new URL(href ?? '').hash).toBe('#/forgot-password');
  });

  describe('with a page to come back to', () => {
    const back = '/web/push-enrolment';
    const withBack = (value: string) => `?appid=${appId}&redirectto=${encodeURIComponent(value)}`;
    const links = [
      ['Sign Up', '/web/signin', '/signup'],
      ['Forgot Password?', '/web/signin', '/forgot-password'],
      ['Sign In', '/web/signup', '/signin'],
      ['Sign In', '/web/forgot-password', '/signin'],
    ] as const;
    /** Clicks a link that stays on the hosted page. */
    const stay = async (name: string, to: string, value: string) => {
      expect(await follow(name, page.network)).toBeUndefined();
      await waitFor(() => expect(location.pathname).toBe(to));
      await wait();
      expect(new URLSearchParams(location.search).get('redirectto')).toBe(value);
      expect(page.network.forwards).toEqual([]);
    };

    describe.each([back, origin + back])('%s on this site', (value) => {
      it.each(links)('%s on %s stays on the hosted pages', async (name, from, to) => {
        await hosted(from + withBack(value), allInApp);
        await stay(name, `/web${to}`, value);
      });

      it('so does Sign In after Forgot Password?', async () => {
        await hosted(`/web/signin${withBack(value)}`, allInApp);
        await stay('Forgot Password?', '/web/forgot-password', value);
        await stay('Sign In', '/web/signin', value);
      });
    });

    /** Clicks a link that leaves for the app, with the open sign-in if there is one. */
    const leave = async (name: string, to: string, query: string) => {
      const target = parts(await follow(name, page.network));
      expect(target.page).toBe(app + to);
      expect(target.query.parent_challenge_id).toBe(new URLSearchParams(query).get('parent_challenge_id') ?? undefined);
    };

    describe.each([
      ['an open sign-in beside it', `${withBack(back)}&parent_challenge_id=parent-1`],
      ['no value', withBack('')],
    ])('%s', (_, query) => {
      it.each(links)('%s on %s goes to the app', async (name, from, to) => {
        await hosted(from + query, allInApp);
        await leave(name, to, query);
      });
    });

    // The sign-in itself cannot end at these.
    it.each([
      ['a page on another site', `https://y.example${back}`],
      ['a page on another site with no scheme', `//y.example${back}`],
      ['a value that is no address', 'https://['],
      ['the start of the hosted pages', '/web'],
      ['a page of this site outside the hosted pages', '/other'],
    ])('%s: Sign In on /web/forgot-password goes to the app', async (_, value) => {
      await hosted(`/web/forgot-password${withBack(value)}`, allInApp);
      await leave('Sign In', '/signin', withBack(value));
    });

    it('a page on another site: the sign-in shows no form and no links', async () => {
      await hosted(`/web/signin${withBack(`https://y.example${back}`)}`, allInApp);
      expect(await screen.findByText('Start the sign-in from the service')).toBeInTheDocument();
      await wait();
      expect(screen.queryAllByRole('link')).toEqual([]);
      expect(page.network.forwards).toEqual([]);
    });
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
