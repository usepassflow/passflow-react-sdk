import { describe, expect, it } from 'vitest';
import { serverScreensOf } from '@/utils/server-screens';
import { bringsLink, decideGate, type GateInput } from '../gate-decision';
import { resolveScreens } from '../resolve-screens';
import type { PassflowScreens } from '../screens';

const ours = { component: () => null };
const all = {
  signIn: ours,
  signUp: ours,
  forgotPassword: ours,
  resetPassword: ours,
  invitation: ours,
  pushApproval: ours,
  accountRecovery: ours,
} satisfies PassflowScreens;

type Input = Partial<Omit<GateInput, 'screens'>> & {
  screens?: PassflowScreens;
  prefix?: string;
  server?: ReturnType<typeof serverScreensOf>;
};
const decide = (path: string, { screens = all, prefix, server, ...input }: Input = {}) => {
  const url = new URL(path, 'https://app.example.com');
  return decideGate({
    isSignedIn: false,
    location: { pathname: url.pathname, search: url.search },
    hash: url.hash,
    screens: resolveScreens(screens, prefix, server, url.origin),
    isRequired: true,
    home: '/',
    cameBack: false,
    isFirstAddress: false,
    hasSignedOut: false,
    signedInHere: false,
    asksAgain: false,
    owesSecondFactor: false,
    ...input,
  });
};

const steps = [
  '/signin',
  '/signin?invite_token=t',
  '/signup',
  '/verify-challenge-otp?type=passwordless&challenge_id=c',
  '/verify-challenge-otp?type=passkey&challenge_id=c',
  '/verify-challenge-magic-link',
  '/forgot-password',
  '/forgot-password/success',
  '/two-factor-verify',
];
const links = [
  '/invitation?invite_token=t',
  '/password/reset?token=t',
  '/two-factor-setup',
  '/two-factor-setup-magic-link/abc',
  '/push-approval?challenge_id=c',
  '/recovery',
  '/recovery#recovery_token=t&user_id=u',
  '/verify-challenge-otp?otp=1&challenge_id=c&app_id=a',
  '/verify-challenge-otp?type=passwordless&flow=approval&challenge_id=c',
];

describe('a sign-in at the address of the home page', () => {
  const screens = { ...all, signIn: { ...ours, route: '/' as const } };

  it('shows the app to a signed-in user, and keeps the other answers', () => {
    expect(decide('/', { screens, isSignedIn: true })).toBe('app');
    expect(decide('/?tab=1', { screens, isSignedIn: true, isRequired: false })).toBe('app');
    expect(decide('/', { screens })).toBe('flow');
    expect(decide('/', { screens, isSignedIn: true, asksAgain: true })).toBe('flow');
    expect(decide('/?invite_token=t', { screens, isSignedIn: true, isFirstAddress: true })).toBe('invitation');
    expect(decide('/signup', { screens, isSignedIn: true })).toBe('asked-page');
  });
});

describe('signed out', () => {
  it.each([...steps, ...links])('%s shows the flow', (path) => {
    expect(decide(path)).toBe('flow');
  });

  it('after a sign-out the page is not remembered', () => {
    expect(decide('/notes', { hasSignedOut: true })).toBe('sign-in');
  });

  it('the home page is not remembered', () => {
    expect(decide('/')).toBe('sign-in');
    expect(decide('/app/?tab=1#x', { home: '/app/?tab=1#x' })).toBe('sign-in');
  });

  it('a return is not remembered, whatever is left in its query', () => {
    expect(decide('/?error=access_denied', { cameBack: true })).toBe('sign-in');
    expect(decide('/?tab=1', { cameBack: true })).toBe('sign-in');
  });

  it.each(['/notes', '/notes?id=7#a', '/?tab=1', '/#pricing', '/billing?error=card_declined'])('%s is remembered', (path) => {
    expect(decide(path)).toBe('sign-in-and-remember');
  });

  it('a page elsewhere is remembered also after a return', () => {
    expect(decide('/billing?error=card_declined', { cameBack: true })).toBe('sign-in-and-remember');
  });

  it('with no list every address of a hosted flow leaves for its page', () => {
    const screens = {};
    expect(decide('/signin', { screens })).toEqual({ hosted: 'signIn' });
    expect(decide('/signup', { screens })).toEqual({ hosted: 'signUp' });
    expect(decide('/forgot-password', { screens })).toEqual({ hosted: 'forgotPassword' });
    expect(decide('/password/reset?token=t', { screens })).toEqual({ hosted: 'resetPassword' });
    expect(decide('/recovery', { screens })).toEqual({ hosted: 'accountRecovery' });
    expect(decide('/invitation?invite_token=t', { screens })).toEqual({ hosted: 'invitation' });
    expect(decide('/signin?invite_token=t', { screens })).toEqual({ hosted: 'invitation' });
    expect(decide('/push-approval?challenge_id=c', { screens })).toBe('sign-in-and-remember');
    expect(decide('/notes', { screens })).toBe('sign-in-and-remember');
  });

  it.each([
    '/verify-challenge-otp?challenge_id=c',
    '/verify-challenge-magic-link?challenge_id=c',
    '/two-factor-verify',
    '/two-factor-setup',
    '/two-factor-setup-magic-link/abc',
    '/forgot-password/success',
  ])('with no list %s is not remembered', (path) => {
    expect(decide(path, { screens: {} })).toBe('sign-in');
    expect(decide(`/auth${path}`, { screens: {}, prefix: '/auth' })).toBe('sign-in');
    expect(decide(path, { screens: {}, prefix: '/auth' })).toBe('sign-in-and-remember');
  });

  it('an invitation that opens in the app does not stop its hosted sign-in', () => {
    const screens = { invitation: ours };
    expect(decide('/invitation?invite_token=t', { screens })).toBe('flow');
    expect(decide('/signin?invite_token=t', { screens })).toEqual({ hosted: 'signIn' });
    expect(decide('/signup?invite_token=t', { screens })).toEqual({ hosted: 'signUp' });
  });

  it('the address of a disabled flow is a page of the app', () => {
    const screens = { ...all, signUp: 'disabled', forgotPassword: 'disabled' } as const;
    expect(decide('/signup', { screens })).toBe('sign-in-and-remember');
    expect(decide('/forgot-password', { screens })).toBe('sign-in-and-remember');
    expect(decide('/signup', { screens, isRequired: false })).toBe('app');
  });
});

describe('a connection in the address', () => {
  const path = '/signin?connection=conn-okta';

  it('shows the form at once, where the form without it asks the server first', () => {
    const base_url = 'https://app.example.com';
    const server = serverScreensOf({ screens: { hosted_login: true, base_url, sign_in: '/signin' } });
    const asks = { screens: {}, server, canAskServer: true };
    expect(decide('/signin', asks)).toEqual({ hosted: 'signIn' });
    expect(decide(path, asks)).toBe('flow');
    expect(decide(path)).toBe('flow');
  });

  const both = `${path}&iss=https%3A%2F%2Fauth.example.com`;

  it('with iss beside it the server is asked first, also when only the app itself lists the form', () => {
    const base_url = 'https://app.example.com';
    const server = serverScreensOf({ screens: { hosted_login: true, base_url, sign_in: '/signin' } });
    expect(decide(both, { screens: {}, server, canAskServer: true })).toEqual({ hosted: 'signIn' });
    expect(decide(both, { canAskServer: true })).toEqual({ hosted: 'signIn' });
    expect(decide(both, { canAskServer: true, isRequired: false })).toEqual({ hosted: 'signIn' });
  });

  it('with iss beside it the form shows when the server may not be asked, or after a sign-out in this tab', () => {
    expect(decide(both, { canAskServer: false })).toBe('flow');
    expect(decide(both, { canAskServer: true, hasSignedOutHere: true })).toBe('flow');
  });

  it.each(['error=access_denied', 'parent_challenge_id=p', 'challenge_id=c', 'invite_token=t'])(
    'with iss and %s beside it the form shows',
    (work) => {
      expect(decide(`${both}&${work}`, { canAskServer: true })).toBe('flow');
    },
  );

  it('with iss beside it nothing changes at a sign-up, and without a sign-in page', () => {
    const server = serverScreensOf({ screens: { hosted_login: false } });
    expect(decide(both.replace('/signin', '/signup'), { canAskServer: true })).toBe('flow');
    expect(decide(both, { screens: {}, server, canAskServer: true })).toBe('no-page');
  });

  it('after a sign-out in this tab an address without a connection still asks the server', () => {
    const base_url = 'https://app.example.com';
    const server = serverScreensOf({ screens: { hosted_login: true, base_url, sign_in: '/signin' } });
    expect(decide('/signin', { screens: {}, server, canAskServer: true, hasSignedOutHere: true })).toEqual({
      hosted: 'signIn',
    });
  });

  it.each(['/notes?connection=conn-okta', '/notes?connection=conn-okta&iss=https%3A%2F%2Fauth.example.com'])(
    '%s asks for the sign-in, and after a sign-out the page is not remembered',
    (page) => {
      expect(decide(page)).toBe('sign-in-and-remember');
      expect(decide(page, { hasSignedOut: true })).toBe('sign-in');
    },
  );

  it('changes nothing for a signed-in user', () => {
    expect(decide('/notes?connection=conn-okta', { isSignedIn: true })).toBe('app');
    expect(decide(path, { isSignedIn: true })).toBe('asked-page');
  });
});

describe('signed in', () => {
  const isSignedIn = true;

  it.each(steps)('%s leaves for the asked page', (path) => {
    expect(decide(path, { isSignedIn })).toBe('asked-page');
  });

  it.each(steps)('%s stays when the sign-in ended on it', (path) => {
    expect(decide(path, { isSignedIn, signedInHere: true })).toBe('flow');
  });

  it.each(steps)('%s stays when the user asked to sign in again', (path) => {
    expect(decide(path, { isSignedIn, asksAgain: true })).toBe('flow');
  });

  const asking = (path: string) => `${path}${path.includes('?') ? '&' : '?'}prompt=login`;

  it.each(steps)('%s stays with prompt=login', (path) => {
    expect(decide(asking(path), { isSignedIn })).toBe('flow');
    expect(decide(asking(path), { isSignedIn, signedInHere: true })).toBe('flow');
    expect(decide(asking(path), { isSignedIn, owesSecondFactor: true })).toBe('flow');
  });

  it('prompt=login holds on the home page until the login there, and never on a page of the app', () => {
    const screens = { ...all, signIn: { ...ours, route: '/' as const } };
    expect(decide('/?prompt=login', { screens, isSignedIn })).toBe('flow');
    expect(decide('/?prompt=login', { screens, isSignedIn, signedInHere: true })).toBe('app');
    expect(decide('/notes?prompt=login', { isSignedIn })).toBe('app');
  });

  it('the second-factor screen stays while the factor is owed', () => {
    expect(decide('/two-factor-verify', { isSignedIn, owesSecondFactor: true })).toBe('flow');
    expect(decide('/signin', { isSignedIn, owesSecondFactor: true })).toBe('asked-page');
  });

  it.each(links)('%s shows the flow', (path) => {
    expect(decide(path, { isSignedIn })).toBe('flow');
  });

  it('a page load at a form with an invitation goes to the invitation', () => {
    const first = { isSignedIn, isFirstAddress: true };
    expect(decide('/signin?invite_token=t', first)).toBe('invitation');
    expect(decide('/signup?invite_token=t', first)).toBe('invitation');
    expect(decide('/signin', first)).toBe('asked-page');
    expect(decide('/signin?invite_token=t', { ...first, signedInHere: true })).toBe('flow');
  });

  it.each(['/', '/notes', '/notes?id=7#a', '/signin/help'])('%s is the app', (path) => {
    expect(decide(path, { isSignedIn })).toBe('app');
  });
});

describe('signed in, with a hosted sign-in', () => {
  const input = { isSignedIn: true, screens: {} };

  it('the forms leave for the asked page, or for the hosted page when the user asked to sign in again', () => {
    expect(decide('/signin', input)).toBe('asked-page');
    expect(decide('/signin', { ...input, signedInHere: true })).toBe('asked-page');
    expect(decide('/signin', { ...input, asksAgain: true })).toEqual({ hosted: 'signIn' });
    expect(decide('/signin?prompt=login', input)).toEqual({ hosted: 'signIn' });
    expect(decide('/signin?prompt=login', { ...input, signedInHere: true })).toBe('asked-page');
  });

  it('an emailed link is still forwarded', () => {
    expect(decide('/invitation?invite_token=t', input)).toEqual({ hosted: 'invitation' });
    expect(decide('/password/reset?token=t', input)).toEqual({ hosted: 'resetPassword' });
    expect(decide('/recovery#recovery_token=t&user_id=u', input)).toEqual({ hosted: 'accountRecovery' });
  });
});

it('a disabled recovery is a page of the app', () => {
  const screens = { ...all, accountRecovery: 'disabled' } as const;
  expect(decide('/recovery', { screens, isRequired: false })).toBe('app');
  expect(decide('/recovery', { screens, isSignedIn: true })).toBe('app');
});

describe('bringsLink finds the recovery token', () => {
  it.each([
    ['in a fragment', '', '#recovery_token=t&user_id=u'],
    ['in a fragment with the account first', '', '#user_id=u&recovery_token=t'],
    ['in the query', '?recovery_token=t&user_id=u', ''],
    ['in the query of a hash route', '', '#/recovery?recovery_token=t&user_id=u'],
  ])('%s', (_, search, hash) => expect(bringsLink(search, hash)).toBe(true));

  it('and nothing in an account alone', () => expect(bringsLink('', '#user_id=u')).toBe(false));
});

describe('when no sign-in is required', () => {
  it.each(['/', '/notes', '/?error=access_denied'])('%s is the app for everybody', (path) => {
    expect(decide(path, { isRequired: false })).toBe('app');
    expect(decide(path, { isRequired: false, hasSignedOut: true, cameBack: true })).toBe('app');
    expect(decide(path, { isRequired: false, isSignedIn: true })).toBe('app');
  });

  it('the listed addresses are still answered', () => {
    expect(decide('/signin', { isRequired: false })).toBe('flow');
    expect(decide('/signin', { isRequired: false, isSignedIn: true })).toBe('asked-page');
    expect(decide('/signup', { isRequired: false, screens: { signIn: ours } })).toEqual({ hosted: 'signUp' });
  });
});

it('with a prefix only the prefixed addresses are screens', () => {
  expect(decide('/auth/signin', { prefix: '/auth' })).toBe('flow');
  expect(decide('/signin', { prefix: '/auth' })).toBe('sign-in-and-remember');
  expect(decide('/signin', { prefix: '/auth', isSignedIn: true })).toBe('app');
});
