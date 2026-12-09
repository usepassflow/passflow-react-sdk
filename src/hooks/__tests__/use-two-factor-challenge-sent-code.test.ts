import {
  PassflowError,
  PassflowSendLimitError,
  PassflowSmsQuotaExceededError,
  TWO_FACTOR_SEND_LIMIT_ERROR_ID,
  TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID,
  type TwoFactorChallengeResponse,
} from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TwoFactorRefusedChallenge } from '@/types/two-factor-errors';
import { isTerminalTwoFactorError } from '@/utils/classify-two-factor-error';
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

/** A refusal from a server that also names the sign-in's challenge. */
const carrying = <E extends Error>(error: E, refused: TwoFactorRefusedChallenge): E =>
  Object.assign(error, { challenge: refused });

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

  it('a refused first code that names the challenge keeps its other methods on offer, through its id', async () => {
    const refused = { challenge_id: 'login', suggested_method: 'sms_otp', alternative_methods: ['email_otp', 'totp'] } as const;
    mockPassflow.twoFactor.requestChallenge.mockRejectedValue(carrying(quota(), refused));
    const { result } = renderHook(() => useTwoFactorChallenge());

    await act(async () => {
      const answer = await result.current.requestChallenge();
      expect(answer).toMatchObject({ ok: false, error: { type: 'sms_quota', challenge: refused } });
    });

    expect(result.current.challenge).toMatchObject({ challenge_id: 'login', method: 'sms_otp' });
    expect(result.current.offeredMethods).toEqual(['email_otp', 'totp']);

    mockPassflow.twoFactor.switchToAlternative.mockResolvedValue(challenge({ challenge_id: 'emailed' }));
    await act(async () => {
      await result.current.switchMethod('email_otp');
    });
    expect(mockPassflow.twoFactor.switchToAlternative).toHaveBeenCalledWith({ challenge_id: 'login', method: 'email_otp' });
  });

  it('a refused first code without the refused method holds no challenge', async () => {
    mockPassflow.twoFactor.requestChallenge.mockRejectedValue(carrying(quota(), { challenge_id: 'login' }));
    const { result } = renderHook(() => useTwoFactorChallenge());

    await act(async () => {
      await result.current.requestChallenge();
    });

    expect(result.current.challenge).toBeNull();
  });

  it('a refused resend that names the challenge keeps the code already sent', async () => {
    const result = await started();
    mockPassflow.twoFactor.switchToAlternative.mockRejectedValue(
      carrying(sendLimit(30), { challenge_id: 'challenge-1', suggested_method: 'email_otp', alternative_methods: ['totp'] }),
    );

    await act(async () => {
      await result.current.resend();
    });

    expect(result.current.challenge).toMatchObject({ challenge_id: 'challenge-1', code_sent_to: 'j***@e***.com' });
  });

  it('switching to a texted code the quota refused keeps the current challenge', async () => {
    const result = await started();
    mockPassflow.twoFactor.switchToAlternative.mockRejectedValue(
      carrying(quota(), { challenge_id: 'login', suggested_method: 'email_otp', alternative_methods: ['totp'] }),
    );

    await act(async () => {
      const answer = await result.current.switchMethod('sms_otp');
      expect(answer).toMatchObject({ ok: false, error: { type: 'sms_quota' } });
    });

    expect(result.current.challenge?.challenge_id).toBe('challenge-1');
    expect(result.current.selectedMethod).toBe('email_otp');
  });

  // REGRESSION: code-send refusal under an unknown key dropped the 2FA challenge
  const refusedUnder = (id: string, status: number) =>
    new PassflowError({ id, message: 'The server says why', status, location: '', time: '' });

  it('a first code refused under a key core has no class for keeps the challenge it names', async () => {
    const refused = { challenge_id: 'login', suggested_method: 'sms_otp', alternative_methods: ['email_otp', 'totp'] } as const;
    mockPassflow.twoFactor.requestChallenge.mockRejectedValue(carrying(refusedUnder('error.sms.credit.empty', 402), refused));
    const { result } = renderHook(() => useTwoFactorChallenge());

    await act(async () => {
      const answer = await result.current.requestChallenge();
      expect(answer).toMatchObject({
        ok: false,
        error: { type: 'send_refused', message: 'The server says why', challenge: refused },
      });
    });

    expect(result.current.challenge).toMatchObject({ challenge_id: 'login', method: 'sms_otp' });
    expect(result.current.offeredMethods).toEqual(['email_otp', 'totp']);
  });

  it('a resend refused under a key core has no class for does not end the sign-in', async () => {
    const result = await started();
    mockPassflow.twoFactor.switchToAlternative.mockRejectedValue(
      carrying(refusedUnder('error.sms.project.daily_cap', 429), {
        challenge_id: 'challenge-1',
        suggested_method: 'email_otp',
        alternative_methods: ['totp'],
      }),
    );

    await act(async () => {
      await result.current.resend();
    });

    expect(result.current.errorDetails?.type).toBe('send_refused');
    expect(isTerminalTwoFactorError(result.current.errorDetails?.type)).toBe(false);
    expect(result.current.challenge).toMatchObject({ challenge_id: 'challenge-1', code_sent_to: 'j***@e***.com' });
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
