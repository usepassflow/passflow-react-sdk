import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createBrowserHistory,
  createHashHistory,
  createMemoryHistory,
  detectPrefix,
  HOSTED_ROUTES,
  isUnderPrefix,
  matchScreen,
  navigateTarget,
  navigateThrough,
  normalizePrefix,
  screenPath,
  ssoPathOf,
} from '../flow-router';

describe('normalizePrefix', () => {
  test.each([
    [undefined, ''],
    ['', ''],
    ['/', ''],
    ['auth', '/auth'],
    ['/auth/', '/auth'],
    ['//web//', '/web'],
    ['/a/b', '/a/b'],
  ])('%s → %s', (input, expected) => expect(normalizePrefix(input)).toBe(expected));
});

describe('matchScreen', () => {
  test('matches a screen at the root and under a prefix', () => {
    expect(matchScreen('/signin', '')).toEqual({ screen: 'signin', params: {} });
    expect(matchScreen('/auth/signup', '/auth')).toEqual({ screen: 'signup', params: {} });
    expect(matchScreen('/auth/signup/', '/auth')).toEqual({ screen: 'signup', params: {} });
  });

  test('prefers the longer path: /forgot-password/success is its own screen', () => {
    expect(matchScreen('/forgot-password/success', '')?.screen).toBe('forgot_password_success');
    expect(matchScreen('/forgot-password', '')?.screen).toBe('forgot_password');
  });

  test('the account recovery is a screen of the flow', () => {
    expect(matchScreen('/recovery', '')?.screen).toBe('account_recovery');
    expect(matchScreen('/web/recovery', '/web', HOSTED_ROUTES)?.screen).toBe('account_recovery');
  });

  test('reads :token, decoded', () => {
    expect(matchScreen('/web/two-factor-setup-magic-link/ab%20c', '/web')).toEqual({
      screen: 'two_factor_setup_magic_link',
      params: { token: 'ab c' },
    });
  });

  test('no match outside the prefix, for unknown paths, or for screens the flow does not render', () => {
    expect(matchScreen('/signin', '/auth')).toBeNull();
    expect(matchScreen('/auth/nope', '/auth')).toBeNull();
    expect(matchScreen('/auth', '/auth')).toBeNull();
  });
});

describe("the address of a company's login page", () => {
  const match = (pathname: string) => matchScreen(pathname, '/web', HOSTED_ROUTES);

  test('is a screen of the hosted login only', () => {
    const found = { screen: 'sso_login', params: { connection: 'conn-okta' } };
    expect(match('/web/sso/conn-okta')).toEqual(found);
    expect(match('/web/sso/conn-okta/')).toEqual(found);
    expect(matchScreen('/web/sso/conn-okta', '/web')).toBeNull();
    expect(match('/web/signin')?.screen).toBe('signin');
  });

  test.each(['/web/sso', '/web/sso/', '/web/sso/conn-okta/open', '/web/sso/conn-okta/open/', '/sso/conn-okta'])(
    '%s is not one',
    (pathname) => expect(match(pathname)).toBeNull(),
  );

  const at = (pathname: string, search = '') => ssoPathOf({ pathname, search }, '/web');
  const factorAt = (redirectto: string) => at('/web/two-factor-verify', `?${new URLSearchParams({ redirectto })}`);

  test('is the way back of a visit to it, without a trailing slash', () => {
    expect(at('/web/sso/conn-okta')).toBe('/web/sso/conn-okta');
    expect(at('/web/sso/conn-okta/', '?appid=app-1')).toBe('/web/sso/conn-okta');
    expect(at('/web/signin')).toBeUndefined();
    expect(at('/web/signin', `?${new URLSearchParams({ redirectto: '/web/sso/conn-okta' })}`)).toBeUndefined();
  });

  test('is the way back of a second factor that was started there', () => {
    expect(factorAt(`${window.location.origin}/web/sso/conn-okta`)).toBe('/web/sso/conn-okta');
    expect(factorAt(`${window.location.origin}/web/signin`)).toBeUndefined();
    expect(factorAt(`${window.location.origin}/other/sso/conn-okta`)).toBeUndefined();
    expect(factorAt('https://evil.example/web/sso/conn-okta')).toBeUndefined();
    expect(factorAt('http://[')).toBeUndefined();
    expect(at('/web/two-factor-verify')).toBeUndefined();
  });
});

describe('detectPrefix', () => {
  test.each([
    ['/signin', ''],
    ['/', ''],
    ['', ''],
    ['/auth/signin', '/auth'],
    ['/auth/signin/', '/auth'],
    ['/auth', '/auth'],
    ['/auth/', '/auth'],
    ['/a/b/forgot-password/success', '/a/b'],
    ['/web/two-factor-setup-magic-link/token123', '/web'],
    ['/web/verify-challenge-otp', '/web'],
    ['/web/recovery', '/web'],
  ])('%s → %s', (pathname, expected) => expect(detectPrefix(pathname)).toBe(expected));

  test("a company's login page tells nothing about the prefix, as any unknown path", () => {
    expect(detectPrefix('/web/sso/conn-okta')).toBe('/web/sso/conn-okta');
    expect(detectPrefix('/web/nope/conn-okta')).toBe('/web/nope/conn-okta');
  });
});

describe('screenPath', () => {
  test('joins the prefix and fills params', () => {
    expect(screenPath('signin', '')).toBe('/signin');
    expect(screenPath('two_factor_verify', '/auth')).toBe('/auth/two-factor-verify');
    expect(screenPath('two_factor_setup_magic_link', '/web', { token: 'a/b' })).toBe('/web/two-factor-setup-magic-link/a%2Fb');
  });
});

describe('isUnderPrefix', () => {
  test('everything is under the empty prefix; otherwise the prefix or below it', () => {
    expect(isUnderPrefix('/dashboard', '')).toBe(true);
    expect(isUnderPrefix('/auth', '/auth')).toBe(true);
    expect(isUnderPrefix('/auth/signin', '/auth')).toBe(true);
    expect(isUnderPrefix('/authors', '/auth')).toBe(false);
    expect(isUnderPrefix('/dashboard', '/auth')).toBe(false);
  });
});

describe.each([
  ['browser', createBrowserHistory],
  ['memory', createMemoryHistory],
])('backToForm in a %s history', (_, create) => {
  const form = { pathname: '/signup', search: '' };
  const code = { pathname: '/verify-challenge-otp', search: '?challenge_id=1' };

  test('goes back only from a screen that a form opened, also after a replace', async () => {
    const history = create();
    history.navigate(form, { replace: false });
    expect(history.backToForm()).toBe(false);
    history.navigate(code, { replace: false, fromForm: true });
    history.navigate({ ...code, search: '?challenge_id=2' }, { replace: true });
    expect(history.backToForm()).toBe(true);
    await vi.waitFor(() => expect(history.read().pathname).toBe('/signup'));
  });

  test('forgets the form on the screen after', () => {
    const history = create();
    history.navigate(code, { replace: false, fromForm: true });
    history.navigate({ pathname: '/two-factor-verify', search: '' }, { replace: false });
    expect(history.backToForm()).toBe(false);
  });
});

describe('the fragment of a sign-in landing', () => {
  const signIn = { pathname: '/auth/signin', search: '' };
  const address = () => window.location.pathname + window.location.hash;

  afterEach(() => window.history.replaceState(null, '', '/'));

  test.each(['#access_token=a&refresh_token=b', '#tfa_token=a', '#challenge_id=a&email_verification_required=true'])(
    'browser: a replace keeps %s, a push drops it',
    (fragment) => {
      window.history.replaceState(null, '', `/auth${fragment}`);
      createBrowserHistory().navigate(signIn, { replace: true });
      expect(address()).toBe(`/auth/signin${fragment}`);
      createBrowserHistory().navigate({ pathname: '/auth/signup', search: '' }, { replace: false });
      expect(address()).toBe('/auth/signup');
    },
  );

  test('browser: a replace drops any other fragment', () => {
    window.history.replaceState(null, '', '/auth#section');
    createBrowserHistory().navigate(signIn, { replace: true });
    expect(address()).toBe('/auth/signin');
  });

  test('hash and memory: the move is theirs alone', () => {
    window.history.replaceState(null, '', '/app#/auth');
    createHashHistory().navigate(signIn, { replace: true });
    expect(address()).toBe('/app#/auth/signin');

    window.history.replaceState(null, '', '/app#tfa_token=a');
    createMemoryHistory().navigate(signIn, { replace: true });
    expect(address()).toBe('/app#tfa_token=a');
  });
});

describe('navigateTarget', () => {
  test.each([
    [{ to: '/notes?id=7#a' }, { pathname: '/notes', search: '?id=7', hash: '#a' }],
    [
      { to: '/notes?id=7', search: 'tab=1' },
      { pathname: '/notes', search: '?tab=1' },
    ],
    [{ to: '/notes#a?b' }, { pathname: '/notes', search: '', hash: '#a?b' }],
  ])('%o', (options, expected) => expect(navigateTarget(options)).toEqual(expected));
});

describe('navigateThrough', () => {
  test('moves the address with its query and fragment, and tells the listeners', () => {
    const history = createBrowserHistory();
    const listener = vi.fn();
    const stop = history.subscribe(listener);
    const entries = window.history.length;

    navigateThrough(history)({ to: '/notes?id=7#a', replace: true });

    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/notes?id=7#a');
    expect(window.history.length).toBe(entries);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('createMemoryHistory', () => {
  test('pushes, replaces and notifies; read is stable between changes', () => {
    const history = createMemoryHistory();
    let calls = 0;
    const unsubscribe = history.subscribe(() => {
      calls += 1;
    });
    const first = history.read();
    expect(history.read()).toBe(first);
    history.navigate({ pathname: '/signup', search: 'a=1' }, { replace: false });
    expect(history.read()).toEqual({ pathname: '/signup', search: '?a=1' });
    history.navigate({ pathname: '/signin', search: '' }, { replace: true });
    expect(history.read()).toEqual({ pathname: '/signin', search: '' });
    expect(calls).toBe(2);
    unsubscribe();
    history.navigate({ pathname: '/x', search: '' }, { replace: false });
    expect(calls).toBe(2);
  });
});
