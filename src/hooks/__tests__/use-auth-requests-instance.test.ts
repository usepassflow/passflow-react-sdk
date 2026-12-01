import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useForgotPassword } from '../use-forgot-password';
import { useJoinInvite } from '../use-join-invite';
import { useResetPassword } from '../use-reset-password';
import { useSignIn } from '../use-signin';
import { useSignUp } from '../use-signup';

vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

// Like core's Passflow: the methods live on the prototype, so two instances share them.
class FakePassflow {
  readonly called: string[] = [];
  async signIn() {
    this.called.push('signIn');
    return {};
  }
  async signUp() {
    this.called.push('signUp');
    return {};
  }
  async resetPassword() {
    this.called.push('resetPassword');
    return {};
  }
  async joinInvitation() {
    this.called.push('joinInvitation');
  }
  async sendPasswordResetEmail() {
    this.called.push('sendPasswordResetEmail');
  }
  isTwoFactorVerificationRequired() {
    return false;
  }
}

const cases = [
  [
    'useSignIn',
    () => useSignIn(),
    (hook: ReturnType<typeof useSignIn>) => hook.fetch({ email: 'a@example.com', password: 'x' }, 'password'),
    'signIn',
  ],
  [
    'useSignUp',
    () => useSignUp(),
    (hook: ReturnType<typeof useSignUp>) =>
      hook.fetch({ user: { email: 'a@example.com', password: 'x' } } as never, 'password'),
    'signUp',
  ],
  [
    'useResetPassword',
    () => useResetPassword(),
    (hook: ReturnType<typeof useResetPassword>) => hook.fetch('new-secret'),
    'resetPassword',
  ],
  [
    'useJoinInvite',
    () => useJoinInvite(),
    (hook: ReturnType<typeof useJoinInvite>) => hook.fetch('invite-token'),
    'joinInvitation',
  ],
  [
    'useForgotPassword',
    () => useForgotPassword(),
    (hook: ReturnType<typeof useForgotPassword>) => hook.fetch({ email: 'a@example.com' }),
    'sendPasswordResetEmail',
  ],
] as const;

describe('auth requests after the provider replaces its instance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(cases)('%s sends the request on the current instance', async (_name, useHook, send, method) => {
    const first = new FakePassflow();
    const current = new FakePassflow();
    vi.mocked(usePassflow).mockReturnValue(first as never);
    const { result, rerender } = renderHook(useHook as () => unknown);

    vi.mocked(usePassflow).mockReturnValue(current as never);
    rerender();
    await act(async () => {
      await (send as (hook: unknown) => Promise<unknown>)(result.current);
    });

    expect(current.called).toEqual([method]);
    expect(first.called).toEqual([]);
  });
});
