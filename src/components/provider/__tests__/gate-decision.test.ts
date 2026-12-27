import { describe, expect, it } from 'vitest';
import { decideGate, type GateInput } from '../gate-decision';

const decide = (path: string, input: Partial<GateInput> = {}) => {
  const url = new URL(path, 'https://app.example.com');
  return decideGate({
    isSignedIn: false,
    location: { pathname: url.pathname, search: url.search },
    hash: url.hash,
    prefix: '',
    home: '/',
    cameBack: false,
    isFirstAddress: false,
    hasSignedOut: false,
    signedInHere: false,
    asksAgain: false,
    owesSecondFactor: false,
    isHostedPage: false,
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
  '/verify-challenge-otp?otp=1&challenge_id=c&app_id=a',
  '/verify-challenge-otp?type=passwordless&flow=approval&challenge_id=c',
];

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

  it('with the hosted page only the forms without an invitation leave for it', () => {
    const isHostedPage = true;
    expect(decide('/signin', { isHostedPage })).toBe('sign-in');
    expect(decide('/signup', { isHostedPage })).toBe('sign-in');
    expect(decide('/signin?invite_token=t', { isHostedPage })).toBe('flow');
    expect(decide('/signup?invite_token=t', { isHostedPage })).toBe('flow');
    expect(decide('/invitation?invite_token=t', { isHostedPage })).toBe('flow');
    expect(decide('/forgot-password', { isHostedPage })).toBe('flow');
    expect(decide('/notes', { isHostedPage })).toBe('sign-in-and-remember');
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

it('with a prefix only the prefixed addresses are screens', () => {
  expect(decide('/auth/signin', { prefix: '/auth' })).toBe('flow');
  expect(decide('/signin', { prefix: '/auth' })).toBe('sign-in-and-remember');
  expect(decide('/signin', { prefix: '/auth', isSignedIn: true })).toBe('app');
});
