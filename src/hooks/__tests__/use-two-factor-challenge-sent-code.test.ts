import {
  PassflowSendLimitError,
  PassflowSmsQuotaExceededError,
  TWO_FACTOR_SEND_LIMIT_ERROR_ID,
  TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID,
  type TwoFactorChallengeResponse,
} from '@passflow/core';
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
  suggested_method: 'email_otp',
  alternative_methods: ['sms_otp', 'totp'],
  expires_at: '2026-12-01T00:00:00Z',
  code_sent_to: 'j***@e***.com',
  expires_in_minutes: 5,
  ...fields,
});

const quota = () =>
  new PassflowSmsQuotaExceededError({
    id: TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID,
    message: 'Too many text messages',
    status: 429,
    location: '',
    time: '',
  });

const sendLimit = (retryAfter?: number) =>
  new PassflowSendLimitError(
    { id: TWO_FACTOR_SEND_LIMIT_ERROR_ID, message: 'Too many', status: 429, location: '', time: '' },
    retryAfter,
  );

/** A refusal from a server that also sends the sign-in's live challenge. */
const carrying = <E extends Error>(error: E, live: TwoFactorChallengeResponse): E => Object.assign(error, { challenge: live });

describe('useTwoFactorChallenge with emailed and texted codes', () => {
  const mockPassflow = {
    twoFactor: {
      requestChallenge: vi.fn(),
      switchToAlternative: vi.fn(),
      verifyV2: vi.fn(),
    },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(usePassflow).mockReturnValue(mockPassflow as unknown as ReturnType<typeof usePassflow>);
  });

  const started = async (initial = challenge()) => {
    mockPassflow.twoFactor.requestChallenge.mockResolvedValue(initial);
    const hook = renderHook(() => useTwoFactorChallenge());
    await act(async () => {
      await hook.result.current.requestChallenge();
    });
    return hook.result;
  };

  it('asks for the challenge without resend, so a reload reuses the live code', async () => {
    const result = await started();

    expect(mockPassflow.twoFactor.requestChallenge).toHaveBeenCalledTimes(1);
    expect(mockPassflow.twoFactor.requestChallenge.mock.calls[0]?.[0]).not.toHaveProperty('resend');
    expect(result.current.challenge?.code_sent_to).toBe('j***@e***.com');
    expect(result.current.offeredMethods).toEqual(['sms_otp', 'totp']);
  });

  it('resend sends a new code for the current method and takes the new challenge', async () => {
    const result = await started();
    const next = challenge({ challenge_id: 'challenge-2' });
    mockPassflow.twoFactor.switchToAlternative.mockResolvedValue(next);

    await act(async () => {
      expect(await result.current.resend()).toEqual({ ok: true, challenge: next });
    });

    expect(mockPassflow.twoFactor.switchToAlternative).toHaveBeenCalledWith({
      challenge_id: 'challenge-1',
      method: 'email_otp',
      resend: true,
    });
    expect(mockPassflow.twoFactor.requestChallenge).toHaveBeenCalledTimes(1);
    expect(result.current.challenge?.challenge_id).toBe('challenge-2');
    expect(result.current.isResending).toBe(false);
  });

  it('a refused resend keeps the code the user has and says when to try again', async () => {
    const result = await started();
    mockPassflow.twoFactor.switchToAlternative.mockRejectedValue(sendLimit(90));

    await act(async () => {
      const answer = await result.current.resend();
      expect(answer).toMatchObject({ ok: false, error: { type: 'send_limited', retryAfter: 90 } });
    });

    expect(result.current.challenge?.challenge_id).toBe('challenge-1');
    expect(result.current.errorDetails).toMatchObject({ type: 'send_limited', retryAfter: 90 });
  });

  it('the text quota on the first request is not the end of the sign-in', async () => {
    mockPassflow.twoFactor.requestChallenge.mockRejectedValue(quota());
    const { result } = renderHook(() => useTwoFactorChallenge());

    await act(async () => {
      const answer = await result.current.requestChallenge();
      expect(answer).toMatchObject({ ok: false, error: { type: 'sms_quota' } });
    });

    expect(result.current.challenge).toBeNull();
  });

  it('a refusal that carries the live challenge keeps its other methods on offer', async () => {
    const live = challenge({
      challenge_id: 'live',
      method: 'sms_otp',
      suggested_method: 'sms_otp',
      alternative_methods: ['email_otp', 'totp'],
    });
    mockPassflow.twoFactor.requestChallenge.mockRejectedValue(carrying(quota(), live));
    const { result } = renderHook(() => useTwoFactorChallenge());

    await act(async () => {
      const answer = await result.current.requestChallenge();
      expect(answer).toMatchObject({ ok: false, error: { type: 'sms_quota', challenge: live } });
    });

    expect(result.current.challenge).toEqual(live);
    expect(result.current.offeredMethods).toEqual(['email_otp', 'totp']);
  });

  it('switching to a texted code the quota refused keeps the current challenge', async () => {
    const result = await started();
    mockPassflow.twoFactor.switchToAlternative.mockRejectedValue(quota());

    await act(async () => {
      const answer = await result.current.switchMethod('sms_otp');
      expect(answer).toMatchObject({ ok: false, error: { type: 'sms_quota' } });
    });

    expect(result.current.challenge?.challenge_id).toBe('challenge-1');
    expect(result.current.selectedMethod).toBe('email_otp');
  });

  it('verifies an emailed code against the current challenge', async () => {
    const result = await started();
    mockPassflow.twoFactor.verifyV2.mockResolvedValue({ access_token: 'a' });

    await act(async () => {
      await result.current.verify('123456', true);
    });

    expect(mockPassflow.twoFactor.verifyV2).toHaveBeenCalledWith({
      challenge_id: 'challenge-1',
      method: 'email_otp',
      response: '123456',
      trust_device: true,
    });
  });
});
