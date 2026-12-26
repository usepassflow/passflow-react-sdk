import { type PassflowPasswordlessResponse, SERVICE_UNAVAILABLE_MESSAGE } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authErrorFor } from '@/utils';
import { useSignUp } from '../use-signup';

// Mock the usePassflow hook
vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

describe('useSignUp', () => {
  const mockPassflow = {
    signUp: vi.fn(),
    passkeyRegister: vi.fn(),
    securityKeyRegister: vi.fn(),
    verifyEmailCode: vi.fn(),
    getAppSettings: vi.fn(),
    passwordlessSignIn: vi.fn(),
    isTwoFactorVerificationRequired: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockPassflow.getAppSettings.mockReset();
    mockPassflow.isTwoFactorVerificationRequired.mockReturnValue(false);
    (usePassflow as any).mockReturnValue(mockPassflow);
  });

  it.each([
    ['password', 'signUp'],
    ['passkey', 'passkeyRegister'],
    ['security-key', 'securityKeyRegister'],
    ['passwordless', 'passwordlessSignIn'],
  ] as const)('REQ-13 passes the agent option to core for %s', async (type, method) => {
    mockPassflow[method].mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useSignUp());
    const payload =
      type === 'security-key'
        ? {
            email: 'test@example.com',
            relying_party_id: 'example.com',
            redirect_url: 'https://example.com/done',
            scopes: ['openid'],
            invite_token: 'invite',
          }
        : { email: 'test@example.com', password: 'test-secret' };

    await act(async () => {
      await result.current.fetch(payload, type, { agentTool: true });
    });

    expect(mockPassflow[method].mock.calls[0]?.[0]).toEqual(payload);
    expect(mockPassflow[method].mock.calls[0]?.at(-1)?.agentTool).toBe(true);
  });

  it.each([
    'error.api.anti_bot.required',
    'error.api.anti_bot.failed',
    'error.anti_bot.provider_missing',
    'error.anti_bot.provider_failed',
    'error.anti_bot.solve_failed',
  ])('REQ-3 and REQ-13 expose safe anti-bot copy synchronously for %s', async (id) => {
    mockPassflow.signUp.mockRejectedValueOnce({ id, message: 'Raw vendor error' });
    const { result } = renderHook(() => useSignUp());
    const payload = { email: 'test@example.com', password: 'test-secret' };
    const expected = { message: 'We could not confirm you are human. Try again.', scope: 'form' };

    await act(async () => {
      const { fetch, readError } = result.current;
      expect(await fetch(payload, 'password')).toBe(false);
      expect(readError()).toEqual(expected);
    });
    expect(result.current.error).toEqual(expected);

    act(() => result.current.reset());
    expect(result.current.readError()).toBeNull();
  });

  it('shows the service-unavailable copy, not the human-check copy, when the anti-bot check is unavailable', async () => {
    mockPassflow.signUp.mockRejectedValueOnce({ id: 'error.api.anti_bot.unavailable', message: 'Raw vendor error' });
    const { result } = renderHook(() => useSignUp());
    await act(async () => {
      expect(await result.current.fetch({ email: 'test@example.com', password: 'test-secret' }, 'password')).toBe(false);
    });
    expect(result.current.error).toEqual({ message: SERVICE_UNAVAILABLE_MESSAGE, scope: 'form' });
  });

  describe.each(['error.api.token.parse.error', 'error.token.invalid.error'])('%s', (id) => {
    it.each([
      ['password', 'signUp'],
      ['passkey', 'passkeyRegister'],
      ['security-key', 'securityKeyRegister'],
      ['passwordless', 'passwordlessSignIn'],
    ] as const)('names the invitation on a %s request that carried one, and only then', async (type, method) => {
      mockPassflow[method].mockRejectedValue({ id, message: 'Operator detail', status: 400 });
      const { result } = renderHook(() => useSignUp());
      const payload = { email: 'test@example.com', password: 'test-secret' };

      await act(async () => {
        await result.current.fetch({ ...payload, invite_token: 'broken' }, type);
      });
      expect(result.current.error).toEqual({ message: 'This invitation link is invalid or has expired.', scope: 'form' });

      await act(async () => {
        await result.current.fetch(payload, type);
      });
      expect(result.current.error).toEqual(authErrorFor('sign-up', type));
    });
  });

  describe('an account that already exists', () => {
    const taken = { id: 'error.api.email.taken', message: 'Private detail', status: 409 };
    const registered = { ...taken, id: 'error.passkey.user.id.is.already.registered' };
    const emailExists = {
      message: 'An account with this email already exists.',
      scope: 'form',
      signInInstead: true,
    };
    const payload = { email: 'test@example.com', password: 'test-secret' };

    it.each([
      ['password', 'signUp', taken, emailExists],
      ['passkey', 'passkeyRegister', registered, emailExists],
      ['security-key', 'securityKeyRegister', registered, emailExists],
      ['passwordless', 'passwordlessSignIn', taken, authErrorFor('sign-up', 'passwordless')],
      ['passwordless', 'passwordlessSignIn', registered, authErrorFor('sign-up', 'passwordless')],
    ] as const)('a %s sign-up (%s) refused with %j', async (type, method, refusal, expected) => {
      mockPassflow[method].mockRejectedValueOnce(refusal);
      const { result } = renderHook(() => useSignUp());
      await act(async () => {
        expect(await result.current.fetch(payload, type)).toBe(false);
        expect(result.current.readError()).toEqual(expected);
      });
      expect(result.current.isError).toBe(true);
      expect(result.current.error).toEqual(expected);
    });

    it('names the username that a security-key sign-up sent', async () => {
      mockPassflow.securityKeyRegister.mockRejectedValueOnce(registered);
      const { result } = renderHook(() => useSignUp());
      await act(async () => {
        await result.current.fetch(
          { username: 'key-owner', relying_party_id: 'example.com', redirect_url: 'https://example.com/done' },
          'security-key',
        );
      });
      expect(result.current.error?.message).toBe('An account with this username already exists.');
    });

    const enterCodeStep = async () => {
      mockPassflow.signUp.mockResolvedValueOnce({
        email_verification_required: true,
        challenge_id: 'challenge',
        message: 'Check your email',
      });
      const hook = renderHook(() => useSignUp());
      await act(async () => {
        await hook.result.current.fetch(payload, 'password');
      });
      expect(hook.result.current.emailCode.step.kind).toBe('code');
      return hook.result;
    };

    it.each(['verify', 'resend'] as const)('a refused %s ends the code step with the error', async (action) => {
      const clearPartialAuthState = vi.fn();
      (usePassflow as any).mockReturnValue({ ...mockPassflow, twoFactor: { clearPartialAuthState } });
      const result = await enterCodeStep();
      (action === 'verify' ? mockPassflow.verifyEmailCode : mockPassflow.signUp).mockRejectedValueOnce(taken);
      await act(async () => {
        const { emailCode } = result.current;
        expect(await (action === 'verify' ? emailCode.verify('123456') : emailCode.resend())).toBeNull();
      });

      expect(result.current.emailCode).toMatchObject({ step: { kind: 'none' }, isVerifying: false, isResending: false });
      expect(result.current.isError).toBe(true);
      expect(result.current.error).toEqual(emailExists);
      expect(clearPartialAuthState).toHaveBeenCalledTimes(1);
    });

    it('a refused resend does not end the step while a code is being verified', async () => {
      const result = await enterCodeStep();
      let refuse!: (error: unknown) => void;
      let accept!: (answer: unknown) => void;
      mockPassflow.signUp.mockReturnValueOnce(new Promise((_resolve, reject) => (refuse = reject)));
      mockPassflow.verifyEmailCode.mockReturnValueOnce(new Promise((resolve) => (accept = resolve)));
      const answer = { access_token: 'token' };
      await act(async () => {
        const { emailCode } = result.current;
        const resending = emailCode.resend();
        const verifying = emailCode.verify('123456');
        refuse(taken);
        await resending;
        accept(answer);
        expect(await verifying).toEqual(answer);
      });
      expect(result.current.isError).toBe(false);
    });
  });

  it('REQ-13 clears readError synchronously after a successful request', async () => {
    mockPassflow.signUp.mockRejectedValueOnce(new Error('failure')).mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useSignUp());
    const payload = { email: 'test@example.com', password: 'test-secret' };

    await act(async () => {
      const { fetch, readError } = result.current;
      expect(await fetch(payload, 'password')).toBe(false);
      expect(readError()).not.toBeNull();
    });
    await act(async () => {
      const { fetch, readError } = result.current;
      expect(await fetch(payload, 'password')).toBe('signed-in');
      expect(readError()).toBeNull();
    });
  });

  describe('REQ-2 security-key operation', () => {
    const payload = { email: 'mailbox@example.com', relying_party_id: 'example.com', redirect_url: 'https://example.com/done' };

    it('reports loading during registration and a form error on cancellation', async () => {
      let reject!: (reason: Error) => void;
      mockPassflow.securityKeyRegister.mockReturnValueOnce(
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
      );
      const { result } = renderHook(() => useSignUp());
      let pending!: ReturnType<typeof result.current.fetch>;
      act(() => {
        pending = result.current.fetch(payload, 'security-key');
      });
      expect(result.current.isLoading).toBe(true);

      await act(async () => {
        reject(new Error('Security key operation was not completed'));
        expect(await pending).toBe(false);
      });
      expect(result.current.error).toEqual(authErrorFor('sign-up', 'security-key'));
      expect(result.current.isLoading).toBe(false);
    });
  });

  it.each([
    ['passkey', 'passkeyRegister'],
    ['security-key', 'securityKeyRegister'],
  ] as const)('REQ-4 forwards the %s email challenge in a PKCE app without replaying the ceremony', async (type, method) => {
    const challenge = 'up-' + type;
    mockPassflow[method].mockResolvedValueOnce({
      email_verification_required: true,
      challenge_id: challenge,
      message: 'Check your email',
    });
    // React owns challenge routing. The PKCE exchange itself runs against real core in the browser spec.
    mockPassflow.getAppSettings.mockResolvedValue({ pkce_enabled: true });
    mockPassflow.verifyEmailCode.mockResolvedValueOnce({ code: 'verified-email-code' });
    const { result } = renderHook(() => useSignUp());
    const payload = { email: 'mailbox@example.com', relying_party_id: 'example.com', redirect_url: 'https://example.com/done' };
    await act(async () => {
      expect(await result.current.fetch(payload, type)).toBe(false);
    });
    expect(result.current.emailCode.step).toMatchObject({ kind: 'code', challengeId: challenge });
    expect(result.current.emailCode.canResend).toBe(false);
    await act(async () => {
      expect(await result.current.emailCode.resend()).toBeNull();
    });
    expect(mockPassflow[method]).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.emailCode.verify('654321');
    });
    expect(mockPassflow.verifyEmailCode).toHaveBeenCalledTimes(1);
    const verification = JSON.stringify(mockPassflow.verifyEmailCode.mock.calls[0]);
    expect(verification).toContain(JSON.stringify(challenge));
    expect(verification).toContain('"654321"');
  });

  describe('password sign up', () => {
    it('should successfully sign up with password', async () => {
      mockPassflow.signUp.mockResolvedValue(undefined);

      const { result } = renderHook(() => useSignUp());

      expect(result.current.isLoading).toBe(false);
      expect(result.current.isError).toBe(false);

      const payload = {
        email: 'test@example.com',
        password: 'password123',
      } as any;

      let signUpResult: boolean | string | PassflowPasswordlessResponse = false;

      await act(async () => {
        signUpResult = await result.current.fetch(payload, 'password');
      });

      expect(signUpResult).toBe('signed-in');
      expect(mockPassflow.signUp).toHaveBeenCalledWith(payload, undefined);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isError).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it('should handle password sign up error', async () => {
      const errorMessage = 'Email already exists';
      mockPassflow.signUp.mockRejectedValue(new Error(errorMessage));

      const { result } = renderHook(() => useSignUp());

      const payload = {
        email: 'test@example.com',
        password: 'password123',
      } as any;

      let signUpResult: boolean | string | PassflowPasswordlessResponse = true;

      await act(async () => {
        signUpResult = await result.current.fetch(payload, 'password');
      });

      expect(signUpResult).toBe(false);
      expect(result.current.isError).toBe(true);
      expect(result.current.error).toEqual(authErrorFor('sign-up', 'password'));
      expect(result.current.isLoading).toBe(false);
    });

    it('should set loading state during password sign up', async () => {
      let resolveSignUp: (value?: any) => void;
      const signUpPromise = new Promise((resolve) => {
        resolveSignUp = resolve;
      });
      mockPassflow.signUp.mockReturnValue(signUpPromise);

      const { result } = renderHook(() => useSignUp());

      const payload = {
        email: 'test@example.com',
        password: 'password123',
      } as any;

      let fetchPromise: Promise<boolean | string | PassflowPasswordlessResponse>;

      act(() => {
        fetchPromise = result.current.fetch(payload, 'password');
      });

      // Should be loading
      await waitFor(() => {
        expect(result.current.isLoading).toBe(true);
      });

      // Resolve the sign up
      act(() => {
        resolveSignUp?.();
      });

      await act(async () => {
        await fetchPromise;
      });

      expect(result.current.isLoading).toBe(false);
    });
  });

  describe('passkey registration', () => {
    it('should successfully register with passkey', async () => {
      mockPassflow.passkeyRegister.mockResolvedValue(undefined);

      const { result } = renderHook(() => useSignUp());

      const payload = {
        email: 'test@example.com',
        firstName: 'John',
        lastName: 'Doe',
      } as any;

      let registerResult: boolean | string | PassflowPasswordlessResponse = false;

      await act(async () => {
        registerResult = await result.current.fetch(payload, 'passkey');
      });

      expect(registerResult).toBe('signed-in');
      expect(mockPassflow.passkeyRegister).toHaveBeenCalledWith(payload, undefined);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isError).toBe(false);
    });

    it('should handle passkey registration error', async () => {
      const errorMessage = 'Passkey registration failed';
      mockPassflow.passkeyRegister.mockRejectedValue(new Error(errorMessage));

      const { result } = renderHook(() => useSignUp());

      const payload = {
        email: 'test@example.com',
        firstName: 'John',
        lastName: 'Doe',
      } as any;

      let registerResult: boolean | string | PassflowPasswordlessResponse = true;

      await act(async () => {
        registerResult = await result.current.fetch(payload, 'passkey');
      });

      expect(registerResult).toBe(false);
      expect(result.current.isError).toBe(true);
      expect(result.current.error).toEqual(authErrorFor('sign-up', 'passkey'));
    });
  });

  describe('passwordless sign up', () => {
    it('should successfully sign up with passwordless', async () => {
      const mockResponse = {
        message: 'Code sent',
      } as any;
      mockPassflow.passwordlessSignIn.mockResolvedValue(mockResponse);

      const { result } = renderHook(() => useSignUp());

      const payload = {
        email: 'test@example.com',
      } as any;

      let signUpResult: boolean | string | PassflowPasswordlessResponse = false;

      await act(async () => {
        signUpResult = await result.current.fetch(payload, 'passwordless');
      });

      expect(signUpResult).toEqual(mockResponse);
      expect(mockPassflow.passwordlessSignIn).toHaveBeenCalledWith(payload, undefined);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isError).toBe(false);
    });

    it('should handle passwordless sign up error', async () => {
      const errorMessage = 'Failed to send code';
      mockPassflow.passwordlessSignIn.mockRejectedValue(new Error(errorMessage));

      const { result } = renderHook(() => useSignUp());

      const payload = {
        email: 'test@example.com',
      } as any;

      let signUpResult: boolean | string | PassflowPasswordlessResponse = true;

      await act(async () => {
        signUpResult = await result.current.fetch(payload, 'passwordless');
      });

      expect(signUpResult).toBe(false);
      expect(result.current.isError).toBe(true);
      expect(result.current.error).toEqual(authErrorFor('sign-up', 'passwordless'));
    });
  });

  describe('reset function', () => {
    it('should reset error state', async () => {
      const errorMessage = 'Test error';
      mockPassflow.signUp.mockRejectedValue(new Error(errorMessage));

      const { result } = renderHook(() => useSignUp());

      // Trigger an error
      await act(async () => {
        await result.current.fetch({ email: 'test@example.com', password: 'test' } as any, 'password');
      });

      expect(result.current.isError).toBe(true);
      expect(result.current.error).toEqual(authErrorFor('sign-up', 'password'));

      // Reset the state
      act(() => {
        result.current.reset();
      });

      expect(result.current.isError).toBe(false);
      expect(result.current.error).toBeNull();
      expect(result.current.isLoading).toBe(false);
    });
  });

  describe('sign-up outcome', () => {
    const passwordPayload = { email: 'test@example.com', password: 'password123' } as any;
    const passkeyPayload = { email: 'test@example.com' } as any;

    for (const [type, payload, call] of [
      ['password', passwordPayload, 'signUp'],
      ['passkey', passkeyPayload, 'passkeyRegister'],
      [
        'security-key',
        { email: 'test@example.com', relying_party_id: 'example.com', redirect_url: 'https://example.com/done' },
        'securityKeyRegister',
      ],
    ] as const) {
      it(`resolves 'two-factor-required' when a ${type} sign-up still owes a second factor`, async () => {
        mockPassflow[call].mockResolvedValue(undefined);
        mockPassflow.isTwoFactorVerificationRequired.mockReturnValue(true);
        const { result } = renderHook(() => useSignUp());

        let outcome: unknown;
        await act(async () => {
          outcome = await result.current.fetch(payload, type);
        });

        expect(outcome).toBe('two-factor-required');
        expect(result.current.isError).toBe(false);
      });

      it(`resolves 'signed-in' when a ${type} sign-up owes nothing more`, async () => {
        mockPassflow[call].mockResolvedValue(undefined);
        mockPassflow.isTwoFactorVerificationRequired.mockReturnValue(false);
        const { result } = renderHook(() => useSignUp());

        let outcome: unknown;
        await act(async () => {
          outcome = await result.current.fetch(payload, type);
        });

        expect(outcome).toBe('signed-in');
      });
    }
  });
});
