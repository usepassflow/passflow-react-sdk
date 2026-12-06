import type { TwoFactorChallengeResponse } from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTwoFactorChallenge } from '../use-two-factor-challenge';

vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

const challenge = (fields: Partial<TwoFactorChallengeResponse> = {}): TwoFactorChallengeResponse => ({
  challenge_id: 'challenge-1',
  method: 'email_otp',
  expires_at: '2026-12-01T00:00:00Z',
  ...fields,
});

describe('useTwoFactorChallenge relying party', () => {
  const mockPassflow = {
    twoFactor: { requestChallenge: vi.fn(), switchToAlternative: vi.fn(), verifyV2: vi.fn() },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(usePassflow).mockReturnValue(mockPassflow as unknown as ReturnType<typeof usePassflow>);
    mockPassflow.twoFactor.requestChallenge.mockResolvedValue(challenge({ alternative_methods: ['passkey'] }));
    mockPassflow.twoFactor.switchToAlternative.mockResolvedValue(challenge({ challenge_id: 'challenge-2', method: 'passkey' }));
  });

  const run = async (relyingPartyId?: string) => {
    const { result } = renderHook(() => useTwoFactorChallenge({ relyingPartyId }));
    await act(async () => {
      await result.current.requestChallenge('password');
    });
    await act(async () => {
      await result.current.resend();
    });
    await act(async () => {
      await result.current.switchMethod('passkey');
    });
  };

  it('sends the relying party with the challenge request, a resend and a switch', async () => {
    await run('login.example.com');

    expect(mockPassflow.twoFactor.requestChallenge).toHaveBeenCalledWith({
      first_factor_method: 'password',
      relying_party_id: 'login.example.com',
    });
    expect(mockPassflow.twoFactor.switchToAlternative).toHaveBeenNthCalledWith(1, {
      challenge_id: 'challenge-1',
      method: 'email_otp',
      resend: true,
      relying_party_id: 'login.example.com',
    });
    expect(mockPassflow.twoFactor.switchToAlternative).toHaveBeenNthCalledWith(2, {
      challenge_id: 'challenge-2',
      method: 'passkey',
      relying_party_id: 'login.example.com',
    });
  });

  it.each([undefined, ''])('sends no relying party field when it is %j', async (relyingPartyId) => {
    await run(relyingPartyId);

    expect(mockPassflow.twoFactor.requestChallenge.mock.calls[0]?.[0]).not.toHaveProperty('relying_party_id');
    expect(mockPassflow.twoFactor.switchToAlternative).toHaveBeenCalledTimes(2);
    for (const [body] of mockPassflow.twoFactor.switchToAlternative.mock.calls) {
      expect(body).not.toHaveProperty('relying_party_id');
    }
  });
});
