import { describe, expect, it } from 'vitest';
import { matchAddress, resolveScreens } from '../resolve-screens';

const Screen = () => null;
const listed = { component: Screen };
const at = (path: string, resolved: ReturnType<typeof resolveScreens>) => matchAddress(path, resolved)?.screen;
const steps = [
  '/verify-challenge-otp',
  '/verify-challenge-magic-link',
  '/two-factor-verify',
  '/two-factor-setup',
  '/two-factor-setup-magic-link/abc',
];

describe('a flow', () => {
  it('that is not listed goes to the hosted page', () => {
    const { flows } = resolveScreens();
    expect(flows.signIn).toEqual({ kind: 'redirect', path: '/signin' });
    expect(flows.signUp).toEqual({ kind: 'redirect', path: '/signup' });
    expect(flows.forgotPassword).toEqual({ kind: 'redirect', path: '/forgot-password' });
    expect(flows.resetPassword).toEqual({ kind: 'redirect', path: '/password/reset' });
    expect(flows.invitation).toEqual({ kind: 'redirect', path: '/invitation' });
  });

  it('may say so itself', () => {
    expect(resolveScreens({ signUp: 'redirect' })).toEqual(resolveScreens({}));
  });

  it('with a component opens at its own address', () => {
    expect(resolveScreens({ signUp: listed }).flows.signUp).toEqual({ kind: 'screen', path: '/signup', component: Screen });
  });

  it('that is disabled has no address', () => {
    const resolved = resolveScreens({ signUp: 'disabled', forgotPassword: 'disabled' });
    expect(resolved.flows.signUp).toEqual({ kind: 'disabled' });
    expect(at('/signup', resolved)).toBeUndefined();
    expect(at('/forgot-password', resolved)).toBeUndefined();
    expect(at('/forgot-password/success', resolved)).toBeUndefined();
    expect(at('/signin', resolved)).toBe('signin');
  });

  it('push approvals are served only when they are listed', () => {
    expect(at('/push-approval', resolveScreens({ signIn: listed }))).toBeUndefined();
    expect(at('/push-approval', resolveScreens({ pushApproval: listed }))).toBe('push_approval');
  });
});

describe('an address', () => {
  it('of a listed screen is the route as written, without the prefix', () => {
    const resolved = resolveScreens({ signUp: { ...listed, route: '/join' }, signIn: listed }, '/auth');
    expect(resolved.flows.signUp).toMatchObject({ path: '/join' });
    expect(at('/join', resolved)).toBe('signup');
    expect(at('/join/', resolved)).toBe('signup');
    expect(at('/auth/join', resolved)).toBeUndefined();
    expect(at('/auth/signup', resolved)).toBeUndefined();
    expect(at('/auth/signin', resolved)).toBe('signin');
    expect(at('/signin', resolved)).toBeUndefined();
  });

  it('is encoded as the browser encodes it', () => {
    const resolved = resolveScreens({ signUp: { ...listed, route: '/entrée' } }, '/café');
    expect(resolved.pathPrefix).toBe('/caf%C3%A9');
    expect(at('/entr%C3%A9e', resolved)).toBe('signup');
    expect(at('/caf%C3%A9/signin', resolved)).toBe('signin');
  });
});

describe('the next steps', () => {
  it.each(['signIn', 'signUp', 'resetPassword', 'invitation'] as const)('are in the app when %s is', (flow) => {
    const resolved = resolveScreens({ [flow]: listed }, '/auth');
    for (const step of steps) expect(at(`/auth${step}`, resolved)).toBeDefined();
  });

  it('are not in the app when no sign-in starts there', () => {
    const resolved = resolveScreens({ forgotPassword: listed, pushApproval: listed });
    for (const step of steps) expect(at(step, resolved)).toBeUndefined();
    expect(at('/forgot-password/success', resolved)).toBe('forgot_password_success');
  });
});
