import { PassflowError } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { afterPasswordReset } from '@/utils/after-password-reset';
import { useResetPassword } from '../use-reset-password';

// Mock the usePassflow hook
vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

describe('useResetPassword', () => {
  const mockPassflow = {
    resetPassword: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (usePassflow as any).mockReturnValue(mockPassflow);
  });

  for (const kind of ['code', 'link'] as const) {
    it(`REQ-20 returns false with the public ${kind} step instead of authenticating`, async () => {
      const message = kind === 'code' ? 'We sent a code.' : 'Follow the link in your email.';
      mockPassflow.resetPassword.mockResolvedValue({
        email_verification_required: true,
        message,
        ...(kind === 'code' ? { challenge_id: 'reset-challenge' } : {}),
      });
      const { result } = renderHook(() => useResetPassword());
      expect(result.current.emailCode.step).toEqual({ kind: 'none' });
      let completed: boolean | undefined;
      await act(async () => {
        completed = await result.current.fetch('Str0ngPassword!724');
      });

      expect(completed).toBe(false);
      expect(result.current.emailCode.step).toEqual(
        kind === 'code' ? { kind, challengeId: 'reset-challenge', message } : { kind, message },
      );
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isError).toBe(false);
      expect(result.current.error).toBe('');

      // Navigation/cancellation of the screen is exercised in Playwright, not via private hook state.
    });
  }

  it('reports a password that was only changed, signs nobody in and keeps the address for the next login', async () => {
    afterPasswordReset.current = undefined;
    const redirect_url = 'https://app.example.com/after';
    mockPassflow.resetPassword.mockResolvedValue({ status: 'password_changed', redirect_url });
    const { result } = renderHook(() => useResetPassword());
    expect(result.current.isPasswordChanged).toBe(false);

    let completed: boolean | undefined;
    await act(async () => {
      completed = await result.current.fetch('Str0ngPassword!724');
    });

    expect(completed).toBe(false);
    expect(result.current).toMatchObject({ isPasswordChanged: true, isError: false, error: '', isLoading: false });
    expect(result.current.isPasswordSaved).toBe(false);
    expect(afterPasswordReset.current).toBe(redirect_url);

    act(() => result.current.reset());
    expect(result.current.isPasswordChanged).toBe(false);
  });

  it('forgets the address of an earlier reset when the new one names none', async () => {
    afterPasswordReset.current = 'https://app.example.com/old';
    mockPassflow.resetPassword.mockResolvedValue({ status: 'password_changed' });
    const { result } = renderHook(() => useResetPassword());
    await act(async () => {
      await result.current.fetch('Str0ngPassword!724');
    });
    expect(result.current.isPasswordChanged).toBe(true);
    expect(afterPasswordReset.current).toBeUndefined();
  });

  it('should successfully reset password', async () => {
    mockPassflow.resetPassword.mockResolvedValue(undefined);

    const { result } = renderHook(() => useResetPassword());

    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(false);

    const newPassword = 'newSecurePassword123';

    let resetResult = false;

    await act(async () => {
      resetResult = await result.current.fetch(newPassword);
    });

    expect(resetResult).toBe(true);
    expect(mockPassflow.resetPassword).toHaveBeenCalledWith(newPassword);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(false);
    expect(result.current.error).toBe('');
  });

  it('should handle reset password error', async () => {
    const errorMessage = 'Invalid or expired reset token';
    mockPassflow.resetPassword.mockRejectedValue(new Error(errorMessage));

    const { result } = renderHook(() => useResetPassword());

    const newPassword = 'newPassword123';

    let resetResult = true;

    await act(async () => {
      resetResult = await result.current.fetch(newPassword);
    });

    expect(resetResult).toBe(false);
    expect(result.current.isError).toBe(true);
    // REQ-17: an unlisted raw error is not user-facing copy.
    expect(result.current.error).toBe("We couldn't save your password. Try again.");
    // REQ-17: failed saves must not leave the caller in a permanently loading state.
    expect(result.current.isLoading).toBe(false);
  });

  it('should set loading state during password reset', async () => {
    let resolveReset: (value?: any) => void;
    const resetPromise = new Promise((resolve) => {
      resolveReset = resolve;
    });
    mockPassflow.resetPassword.mockReturnValue(resetPromise);

    const { result } = renderHook(() => useResetPassword());

    const newPassword = 'newPassword123';

    let fetchPromise: Promise<boolean>;

    act(() => {
      fetchPromise = result.current.fetch(newPassword);
    });

    // Should be loading
    await waitFor(() => {
      expect(result.current.isLoading).toBe(true);
    });

    // Resolve the reset
    act(() => {
      resolveReset?.();
    });

    await act(async () => {
      await fetchPromise;
    });

    expect(result.current.isLoading).toBe(false);
  });

  it('should reset error state', async () => {
    const errorMessage = 'Test error';
    mockPassflow.resetPassword.mockRejectedValue(new Error(errorMessage));

    const { result } = renderHook(() => useResetPassword());

    // Trigger an error
    await act(async () => {
      await result.current.fetch('newPassword123');
    });

    expect(result.current.isError).toBe(true);
    // REQ-17: an unlisted raw error is not user-facing copy.
    expect(result.current.error).toBe("We couldn't save your password. Try again.");

    // Reset the state
    act(() => {
      result.current.reset();
    });

    expect(result.current.isError).toBe(false);
    expect(result.current.error).toBe('');
    expect(result.current.isLoading).toBe(false);
  });

  it('should handle password validation errors', async () => {
    const errorMessage = 'Password does not meet requirements';
    mockPassflow.resetPassword.mockRejectedValue(new Error(errorMessage));

    const { result } = renderHook(() => useResetPassword());

    const weakPassword = '123';

    let resetResult = true;

    await act(async () => {
      resetResult = await result.current.fetch(weakPassword);
    });

    expect(resetResult).toBe(false);
    expect(result.current.isError).toBe(true);
    // REQ-17: an unlisted raw error is not user-facing copy.
    expect(result.current.error).toBe("We couldn't save your password. Try again.");
  });

  it('should handle network errors during password reset', async () => {
    const errorMessage = 'Network error';
    mockPassflow.resetPassword.mockRejectedValue(new Error(errorMessage));

    const { result } = renderHook(() => useResetPassword());

    let resetResult = true;

    await act(async () => {
      resetResult = await result.current.fetch('newPassword123');
    });

    expect(resetResult).toBe(false);
    expect(result.current.isError).toBe(true);
    // REQ-17: an unlisted raw error is not user-facing copy.
    expect(result.current.error).toBe("We couldn't save your password. Try again.");
  });

  it('says so when the app does not sign users in this way, and asks for no new link', async () => {
    const id = 'error.request.challenge.unsupported.by.app';
    const error = new PassflowError({ id, message: 'Raw server message.', status: 401, location: '', time: '' });
    mockPassflow.resetPassword.mockRejectedValue(error);
    const { result } = renderHook(() => useResetPassword());
    await act(() => result.current.fetch('Str0ngPassword!724'));
    expect(result.current.error).toBe("This service doesn't use passwords. Sign in another way.");
    expect(result.current.isPasswordSaved).toBe(false);
  });

  describe('a 403 after the new password was sent', () => {
    const savedText = 'Your new password is saved. Go back to the service and sign in with your new password.';
    const refuse = async (id: string) => {
      mockPassflow.resetPassword.mockRejectedValue(
        new PassflowError({ id, message: 'Raw server message.', status: 403, location: '', time: '' }),
      );
      const { result } = renderHook(() => useResetPassword());
      expect(result.current.isPasswordSaved).toBe(false);
      let completed: boolean | undefined;
      await act(async () => {
        completed = await result.current.fetch('Str0ngPassword!724');
      });
      expect(completed).toBe(false);
      expect(result.current.isError).toBe(true);
      expect(result.current.isLoading).toBe(false);
      return result;
    };

    it('reports the password as saved when the user must sign in again, until reset', async () => {
      const result = await refuse('error.reset.password_saved.sign_in_again');
      expect(result.current.isPasswordSaved).toBe(true);
      expect(result.current.isSignInFromApp).toBe(true);
      expect(result.current.error).toBe(savedText);

      act(() => result.current.reset());
      expect(result.current.isPasswordSaved).toBe(false);
      expect(result.current.isSignInFromApp).toBe(false);
      expect(result.current.isError).toBe(false);
      expect(result.current.error).toBe('');
    });

    describe('a login that is refused after the reset', () => {
      const reset = async (id: string, message: string, claims: object, status = 403, inAddress = false) => {
        const token = `x.${btoa(JSON.stringify({ type: 'password_reset', ...claims }))}.x`;
        window.history.replaceState(null, '', inAddress ? `/web/password/reset?token=${token}` : '/');
        mockPassflow.resetPassword.mockRejectedValue(new PassflowError({ id, message, status, location: '', time: '' }));
        const { result } = renderHook(() => useResetPassword());
        await act(() => result.current.fetch('Str0ngPassword!724', inAddress ? undefined : token));
        window.history.replaceState(null, '', '/');
        return result.current;
      };

      for (const id of ['error.api.hook.denied', 'error.api.login_gate.refused']) {
        for (const inAddress of [false, true]) {
          it(`${id} says the password is saved, in our words and not the server's (token in the address: ${inAddress})`, async () => {
            expect(await reset(id, 'Ask your manager for access.', {}, 403, inAddress)).toMatchObject({
              isPasswordSaved: true,
              isSignInRefused: true,
              isSignInFromApp: false,
              isPasswordChanged: false,
              isError: true,
              error: "You can't log in to this app right now. Ask its administrator.",
            });
          });

          it(`${id} says nothing of the kind on a link that continues a sign-up (token in the address: ${inAddress})`, async () => {
            const claims = { registration_continuation: 'mailbox' };
            expect(await reset(id, 'Ask your manager for access.', claims, 403, inAddress)).toMatchObject({
              isPasswordSaved: false,
              isSignInRefused: false,
              error: 'This link is invalid or has expired. Request a new one.',
            });
          });
        }
      }

      it('a token that holds no object fails like any other', async () => {
        mockPassflow.resetPassword.mockRejectedValue(new Error('x'));
        const { result } = renderHook(() => useResetPassword());
        await act(() => result.current.fetch('Str0ngPassword!724', `x.${btoa('null')}.x`));
        expect(result.current).toMatchObject({ isLoading: false, isError: true, isPasswordSaved: false });
      });

      it('does not say so when the check before the login was not available', async () => {
        expect(await reset('error.api.hook.unavailable', 'Raw server message.', {}, 503)).toMatchObject({
          isPasswordSaved: false,
          isSignInRefused: false,
          error: "We couldn't save your password. Try again.",
        });
      });
    });

    it('does not report the password as saved for another error id', async () => {
      const result = await refuse('error.unlisted');
      expect(result.current.isPasswordSaved).toBe(false);
      expect(result.current.error).toBe('This link is invalid or has expired. Request a new one.');
    });
  });
});
