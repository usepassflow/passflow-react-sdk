import { screen } from '@testing-library/react';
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
  wait,
  without,
} from './support/server-screens';

// A sign-in that has started stays the same one while the user moves between the app and the hosted page.

let page: Page;
const open = async (path: string, options: Parameters<typeof openPage>[1]) => {
  page = await openPage(path, options);
  await wait();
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
    expect(page.network.forwards.map(parts)).toEqual([{ page: passflowUrl + to, query: { ...openQuery, ...added } }]);
  });

  it('leaves at once also after a start that got no answer, with no button', async () => {
    await open(`/signup${request}`, { screens: without('sign_up'), before: () => writeOidcSlot({ state: 'other' }) });
    expect(page.network.forwards.map(parts)).toEqual([{ page: `${passflowUrl}/web/signup`, query: openQuery }]);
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

describe('from one screen of the app to another', () => {
  it.each([
    ['/signin', 'Sign Up', '/signup'],
    ['/signin', 'Forgot Password?', '/forgot-password'],
    ['/signup', 'Sign In', '/signin'],
    ['/forgot-password', 'Sign In', '/signin'],
  ])('on %s, %s', async (from, name, to) => {
    await open(from + request, { screens: allInApp });
    expect(await follow(name, page.network)).toBeUndefined();
    await wait();
    expect(location.pathname).toBe(to);
    expect(Object.fromEntries(new URLSearchParams(location.search))).toMatchObject(openQuery);
    expect(page.network.forwards).toEqual([]);
  });

  it('there and back', async () => {
    await open(`/signin${request}`, { screens: allInApp });
    await follow('Sign Up', page.network);
    await follow('Sign In', page.network);
    await form();
    expect(address()).toBe(`/signin${request}`);
  });
});

describe('on the hosted page', () => {
  const app = 'https://x.example/app';
  const hosted = (path: string, screens: Record<string, unknown> | undefined) =>
    open(path, {
      screens: screens && { ...screens, base_url: app },
      settings: { pkce_enabled: false },
      props: () => ({ url: origin, hostedSession: true }),
      children: ({ PassflowFlow }) => <PassflowFlow pathPrefix='/web' />,
      before: ({ endpoints }) => {
        const error = { id: 'error.api.hosted_session.required', status: 401, message: 'x', location: '', time: '' };
        endpoints.set('/auth/session/info', { status: 401, data: { error } });
      },
    });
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
    await wait();
    expect(location.pathname).toBe(to);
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
    expect(document.querySelector('input')).not.toBeNull();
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
