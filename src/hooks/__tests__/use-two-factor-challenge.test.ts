import type { TwoFactorChallengeResponse } from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { challengeMethods, useTwoFactorChallenge } from '../use-two-factor-challenge';

vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

const challenge = (fields: Partial<TwoFactorChallengeResponse> = {}): TwoFactorChallengeResponse => ({
  challenge_id: 'challenge-1',
  method: 'totp',
  expires_at: '2026-12-01T00:00:00Z',
  ...fields,
});

describe('challengeMethods', () => {
  it('REQ-1 lists the suggestion first, then the method, then the alternatives', () => {
    expect(
      challengeMethods(
        challenge({ method: 'totp', suggested_method: 'passkey', alternative_methods: ['email_otp', 'sms_otp'] }),
      ),
    ).toEqual(['passkey', 'totp', 'email_otp', 'sms_otp']);
  });

  it('REQ-1 lists each method once', () => {
    expect(
      challengeMethods(
        challenge({
          method: 'totp',
          suggested_method: 'totp',
          alternative_methods: ['email_otp', 'totp', 'email_otp', 'passkey'],
        }),
      ),
    ).toEqual(['totp', 'email_otp', 'passkey']);
  });

  it('REQ-1 drops a suggestion repeated among the alternatives', () => {
    expect(
      challengeMethods(
        challenge({ method: 'email_otp', suggested_method: 'passkey', alternative_methods: ['passkey', 'totp'] }),
      ),
    ).toEqual(['passkey', 'email_otp', 'totp']);
  });

  it('REQ-1 starts with the method when the challenge carries no suggestion', () => {
    expect(challengeMethods(challenge({ method: 'sms_otp', alternative_methods: ['totp'] }))).toEqual(['sms_otp', 'totp']);
  });

  it('REQ-1 gives the method alone when nothing else is sent', () => {
    expect(challengeMethods(challenge({ method: 'totp' }))).toEqual(['totp']);
  });

  it('REQ-1 gives no methods without a challenge', () => {
    expect(challengeMethods(null)).toEqual([]);
  });
});

describe('useTwoFactorChallenge', () => {
  const mockPassflow = {
    twoFactor: {
      requestChallenge: vi.fn(),
      switchToAlternative: vi.fn(),
      verify: vi.fn(),
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usePassflow).mockReturnValue(mockPassflow as unknown as ReturnType<typeof usePassflow>);
  });

  it('REQ-1 has no suggestion, hint or methods before a challenge is requested', () => {
    const { result } = renderHook(() => useTwoFactorChallenge());

    expect(result.current.suggestedMethod).toBeNull();
    expect(result.current.accountHint).toBeNull();
    expect(result.current.methods).toEqual([]);
  });

  it('REQ-1 takes the suggested method and the account hint from the challenge answer', async () => {
    mockPassflow.twoFactor.requestChallenge.mockResolvedValue(
      challenge({
        method: 'totp',
        suggested_method: 'passkey',
        alternative_methods: ['email_otp'],
        account_hint: 'h***@example.com',
      }),
    );
    const { result } = renderHook(() => useTwoFactorChallenge());

    await act(async () => {
      await result.current.requestChallenge();
    });

    expect(result.current.suggestedMethod).toBe('passkey');
    expect(result.current.accountHint).toBe('h***@example.com');
    expect(result.current.methods).toEqual(['passkey', 'totp', 'email_otp']);
  });

  it('REQ-1 falls back to the method and gives a null hint when the answer carries neither field', async () => {
    mockPassflow.twoFactor.requestChallenge.mockResolvedValue(challenge({ method: 'email_otp' }));
    const { result } = renderHook(() => useTwoFactorChallenge());

    await act(async () => {
      await result.current.requestChallenge();
    });

    expect(result.current.suggestedMethod).toBe('email_otp');
    expect(result.current.accountHint).toBeNull();
    expect(result.current.methods).toEqual(['email_otp']);
  });

  it('REQ-1 takes the suggestion and the hint from the switch answer when they differ from the first', async () => {
    mockPassflow.twoFactor.requestChallenge.mockResolvedValue(
      challenge({
        challenge_id: 'challenge-1',
        method: 'totp',
        suggested_method: 'totp',
        alternative_methods: ['email_otp', 'passkey'],
        account_hint: 'h***@example.com',
      }),
    );
    mockPassflow.twoFactor.switchToAlternative.mockResolvedValue(
      challenge({
        challenge_id: 'challenge-2',
        method: 'email_otp',
        suggested_method: 'passkey',
        alternative_methods: ['totp'],
        account_hint: '+1******89',
      }),
    );
    const { result } = renderHook(() => useTwoFactorChallenge());
    await act(async () => {
      await result.current.requestChallenge();
    });
    expect(result.current.suggestedMethod).toBe('totp');

    await act(async () => {
      await result.current.switchMethod('email_otp');
    });

    expect(mockPassflow.twoFactor.switchToAlternative).toHaveBeenCalledWith({
      challenge_id: 'challenge-1',
      method: 'email_otp',
    });
    expect(result.current.suggestedMethod).toBe('passkey');
    expect(result.current.accountHint).toBe('+1******89');
    expect(result.current.methods).toEqual(['passkey', 'email_otp', 'totp']);
  });

  it('REQ-1 keeps no earlier suggestion or hint when the switch answer sends none', async () => {
    mockPassflow.twoFactor.requestChallenge.mockResolvedValue(
      challenge({
        method: 'totp',
        suggested_method: 'passkey',
        alternative_methods: ['email_otp'],
        account_hint: 'h***@example.com',
      }),
    );
    mockPassflow.twoFactor.switchToAlternative.mockResolvedValue(
      challenge({ challenge_id: 'challenge-2', method: 'email_otp', alternative_methods: ['totp'] }),
    );
    const { result } = renderHook(() => useTwoFactorChallenge());
    await act(async () => {
      await result.current.requestChallenge();
    });

    await act(async () => {
      await result.current.switchMethod('email_otp');
    });

    expect(result.current.suggestedMethod).toBe('email_otp');
    expect(result.current.accountHint).toBeNull();
    expect(result.current.methods).toEqual(['email_otp', 'totp']);
  });
});
