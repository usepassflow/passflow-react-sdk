import { TokenDeliveryMode } from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEmailCodeStep } from '../use-email-code-step';
import { useJoinInvite } from '../use-join-invite';
import { usePassflow } from '../use-passflow';
import { usePasswordlessComplete } from '../use-passwordless-complete';
import { useResetPassword } from '../use-reset-password';
import { useSignIn } from '../use-signin';
import { useSignUp } from '../use-signup';

vi.mock('../use-passflow', () => ({ usePassflow: vi.fn() }));

const noCookies = { token_delivery: 'cookie', cookies: [] };
const secondFactor = { ...noCookies, requires_2fa: true, tfa_token: 'tfa' };
const emailStep = { ...noCookies, email_verification_required: true, challenge_id: 'row', message: 'We sent a code.' };

const install = (answer: unknown, instance: object = {}) => {
  const respond = async () => answer;
  vi.mocked(usePassflow).mockReturnValue({
    getDeliveryMode: () => TokenDeliveryMode.JsonBody,
    isTwoFactorVerificationRequired: () => answer === secondFactor,
    signIn: respond,
    signUp: respond,
    passkeyAuthenticate: respond,
    passkeyRegister: respond,
    securityKeyAuthenticate: respond,
    securityKeyRegister: respond,
    resetPassword: respond,
    passwordlessSignIn: respond,
    passwordlessSignInComplete: respond,
    joinInvitation: respond,
    verifyEmailCode: respond,
    ...instance,
  } as unknown as ReturnType<typeof usePassflow>);
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

const credentials = { email: 'user@example.com', password: 'password' };
const signInFailed = {
  password: "We couldn't sign you in. Check your details and try again.",
  passkey: "We couldn't complete passkey sign-in. Try again or use another sign-in method.",
  'security-key': "We couldn't complete security key sign-in. Try again or use another sign-in method.",
};

describe('an answer that set no cookies and names no step is a failure', () => {
  it.each(['password', 'passkey', 'security-key'] as const)('%s sign-in', async (type) => {
    install(noCookies);
    const { result } = renderHook(() => useSignIn());
    await act(async () => expect(await result.current.fetch(credentials, type)).toBe(false));
    expect(result.current.error?.message).toBe(signInFailed[type]);
  });

  it.each(['password', 'passkey', 'security-key'] as const)('%s sign-up', async (type) => {
    install(noCookies);
    const { result } = renderHook(() => useSignUp());
    await act(async () => expect(await result.current.fetch(credentials, type)).toBe(false));
    expect(result.current.isError).toBe(true);
    if (type === 'password') {
      expect(result.current.error?.message).toBe(
        "We couldn't create your account. Check the information you entered and try again.",
      );
    }
  });

  it('new password', async () => {
    install(noCookies);
    const { result } = renderHook(() => useResetPassword());
    await act(async () => expect(await result.current.fetch('password')).toBe(false));
    expect(result.current.error).toBe("We couldn't save your password. Try again.");
  });

  it('passwordless code or link', async () => {
    install(noCookies);
    const { result } = renderHook(() => usePasswordlessComplete());
    await act(async () => expect(await result.current.fetch({ challenge_id: 'row', otp: '123456' })).toBeNull());
    expect(result.current.error).toBe(
      'This verification request is no longer available. Start again to request a new link or code.',
    );
  });

  it('invitation', async () => {
    install(noCookies);
    const { result } = renderHook(() => useJoinInvite());
    await act(async () => expect(await result.current.fetch('invite')).toBeNull());
    expect(result.current.error).toBe("We couldn't accept this invitation. Try again.");
  });

  it.each(['verify', 'resend'] as const)('emailed code: %s', async (action) => {
    install(noCookies);
    const onRelease = vi.fn();
    const { result } = renderHook(() => useEmailCodeStep({ resend: async () => noCookies, onRelease }));
    act(() => {
      result.current.enter(emailStep);
    });
    await act(async () => expect(await result.current[action]('123456')).toBeNull());
    expect(result.current.error).toBe("We couldn't verify the code. Go back and start again.");
    expect(result.current.step.kind).toBe('code');
    expect(onRelease).not.toHaveBeenCalled();
  });
});

describe('an answer that set no cookies keeps the step it names', () => {
  it.each([
    ['sign-in', useSignIn],
    ['sign-up', useSignUp],
  ] as const)('%s', async (_name, useHook) => {
    install(secondFactor);
    const { result, rerender } = renderHook(() => useHook());
    await act(async () => expect(await result.current.fetch(credentials, 'password')).toBe('two-factor-required'));
    expect(result.current.isError).toBe(false);

    install(emailStep);
    rerender();
    await act(async () => expect(await result.current.fetch(credentials, 'password')).toBe(false));
    expect(result.current.isError).toBe(false);
    expect(result.current.emailCode.step.kind).toBe('code');
  });

  it('emailed code followed by a second factor', async () => {
    install(secondFactor);
    const { result } = renderHook(() => useEmailCodeStep());
    act(() => {
      result.current.enter(emailStep);
    });
    await act(async () => expect(await result.current.verify('123456')).toBe(secondFactor));
  });
});

it.each([
  ['a token exchange', { getDeliveryMode: () => TokenDeliveryMode.BFF }],
  ['a hosted session', { hostedSession: {} }],
])('with %s the answer is a sign-in as before', async (_name, instance) => {
  install(noCookies, instance);
  const { result } = renderHook(() => useSignIn());
  await act(async () => expect(await result.current.fetch(credentials, 'password')).toBe('signed-in'));
});

it('a passwordless start is not a sign-in answer', async () => {
  install(noCookies);
  const { result } = renderHook(() => useSignIn());
  await act(async () => expect(await result.current.fetch(credentials, 'passwordless')).toBe(noCookies));
});
