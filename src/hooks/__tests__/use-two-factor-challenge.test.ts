import type { TwoFactorChallengeResponse, TwoFactorVerifyResponseV2 } from '@passflow/core';
import { startAuthentication } from '@simplewebauthn/browser';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { challengeMethods, useTwoFactorChallenge } from '../use-two-factor-challenge';

vi.mock('@simplewebauthn/browser', () => ({ startAuthentication: vi.fn() }));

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
      verifyV2: vi.fn(),
    },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(usePassflow).mockReturnValue(mockPassflow as unknown as ReturnType<typeof usePassflow>);
  });

  afterEach(() => vi.unstubAllGlobals());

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

  const options = { challenge: 'AQID', rpId: 'example.test', userVerification: 'preferred' };
  const assertion: Awaited<ReturnType<typeof startAuthentication>> = {
    id: 'AQ',
    rawId: 'AQ',
    type: 'public-key',
    clientExtensionResults: {},
    response: { authenticatorData: 'Ag', clientDataJSON: 'Aw', signature: 'BA', userHandle: 'BQ' },
  };
  const verified = { access_token: 'access-token', refresh_token: 'refresh-token' };
  const classified = (id: string, status: number) => Object.assign(new Error('Second factor refused'), { id, status });
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  };

  async function startWith(initial: TwoFactorChallengeResponse) {
    mockPassflow.twoFactor.requestChallenge.mockResolvedValue(initial);
    const hook = renderHook(() => useTwoFactorChallenge());
    await act(async () => {
      expect(await hook.result.current.requestChallenge()).toEqual({ ok: true, challenge: initial });
    });
    return hook.result;
  }

  const passkeyChallenge = (webauthn_options: unknown = options) =>
    challenge({
      method: 'passkey',
      webauthn_options: webauthn_options as TwoFactorChallengeResponse['webauthn_options'],
    });

  it.each([true, false])('REQ-3 offers web push regardless of WebAuthn support = %s', async (webAuthn) => {
    vi.stubGlobal('PublicKeyCredential', webAuthn ? class {} : undefined);
    const result = await startWith(
      challenge({
        suggested_method: 'passkey',
        alternative_methods: ['recovery_codes', 'email_otp', 'sms_otp', 'push_fcm', 'push_webpush', 'totp', 'passkey'],
      }),
    );

    expect(result.current.offeredMethods).toEqual(
      webAuthn
        ? ['passkey', 'recovery_codes', 'email_otp', 'sms_otp', 'push_webpush']
        : ['recovery_codes', 'email_otp', 'sms_otp', 'push_webpush'],
    );
  });

  it('reports a failed request through its result and both error fields', async () => {
    const error = classified('error.2fa.not_enabled', 400);
    mockPassflow.twoFactor.requestChallenge.mockRejectedValue(error);
    const { result } = renderHook(() => useTwoFactorChallenge());

    await act(async () => {
      expect(await result.current.requestChallenge()).toMatchObject({ ok: false, error: { type: 'not_enabled' } });
    });
    expect(result.current.challenge).toBeNull();
    expect(result.current.error).toBe(error);
    expect(result.current.errorDetails).toMatchObject({ type: 'not_enabled' });
  });

  it('preserves the challenge after a failed switch and returns the replacement on success', async () => {
    const initial = challenge({ alternative_methods: ['recovery_codes'] });
    const replacement = challenge({ challenge_id: 'challenge-2', method: 'recovery_codes' });
    const error = classified('error.2fa.rate_limit_exceeded', 429);
    mockPassflow.twoFactor.switchToAlternative.mockRejectedValueOnce(error).mockResolvedValueOnce(replacement);
    const result = await startWith(initial);

    await act(async () => {
      expect(await result.current.switchMethod('recovery_codes')).toMatchObject({ ok: false, error: { type: 'rate_limited' } });
    });
    expect(result.current.challenge).toEqual(initial);
    expect(result.current.error).toBe(error);
    expect(result.current.errorDetails).toMatchObject({ type: 'rate_limited' });

    act(() => result.current.clearError());
    expect(result.current.error).toBeNull();
    expect(result.current.errorDetails).toBeNull();
    expect(result.current.challenge).toEqual(initial);

    await act(async () => {
      expect(await result.current.switchMethod('recovery_codes')).toEqual({ ok: true, challenge: replacement });
    });
    expect(result.current.challenge).toEqual(replacement);
  });

  it.each([false, true])('exposes passkey phases for legacy string options = %s', async (legacy) => {
    const initial = passkeyChallenge(legacy ? JSON.stringify({ ...options, expires: '2030-01-01T00:00:00Z' }) : options);
    const result = await startWith(initial);
    const browser = deferred<typeof assertion>();
    const server = deferred<typeof verified>();
    vi.mocked(startAuthentication).mockReturnValue(browser.promise);
    mockPassflow.twoFactor.verifyV2.mockReturnValue(server.promise);

    expect(result.current.passkeyPhase).toBe('idle');
    let submission!: Promise<TwoFactorVerifyResponseV2 | null>;
    act(() => {
      submission = result.current.verifyPasskey({ trustDevice: legacy });
    });
    expect(result.current.passkeyPhase).toBe('prompting');
    await act(async () => browser.resolve(assertion));
    expect(result.current.passkeyPhase).toBe('verifying');
    await act(async () => {
      server.resolve(verified);
      expect(await submission).toEqual(verified);
    });
    expect(result.current.passkeyPhase).toBe('idle');
    expect(result.current.cancelled).toBe(false);
  });

  it('a cancelled ceremony reports cancellation, not an error, and can be cleared', async () => {
    const initial = passkeyChallenge();
    const result = await startWith(initial);
    vi.mocked(startAuthentication).mockRejectedValue(new DOMException('Dismissed', 'NotAllowedError'));
    mockPassflow.twoFactor.verifyV2.mockResolvedValue(verified);

    await act(async () => {
      expect(await result.current.verifyPasskey()).toBeNull();
    });
    expect(result.current.cancelled).toBe(true);
    expect(result.current.passkeyPhase).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(result.current.errorDetails).toBeNull();

    act(() => result.current.clearError());
    expect(result.current.cancelled).toBe(false);
    expect(result.current.challenge).toEqual(initial);
  });

  it('a rejected assertion reports a wrong answer and preserves the challenge', async () => {
    const initial = passkeyChallenge();
    const result = await startWith(initial);
    const error = classified('error.2fa.verify.fail.error', 401);
    vi.mocked(startAuthentication).mockResolvedValue(assertion);
    mockPassflow.twoFactor.verifyV2.mockRejectedValue(error);

    await act(async () => {
      expect(await result.current.verifyPasskey()).toBeNull();
    });
    expect(result.current.cancelled).toBe(false);
    expect(result.current.passkeyPhase).toBe('idle');
    expect(result.current.error).toBe(error);
    expect(result.current.errorDetails).toMatchObject({ type: 'invalid_code', isRecoverable: true });
    expect(result.current.challenge).toEqual(initial);
  });

  it('sends a recovery code without spaces, and any other answer as it is', async () => {
    mockPassflow.twoFactor.verifyV2.mockResolvedValue(verified);
    const recoveryCode = await startWith(challenge({ method: 'recovery_codes' }));
    await act(() => recoveryCode.current.verify(' ABCD EFGH-JKMN PQRS'));
    expect(mockPassflow.twoFactor.verifyV2).toHaveBeenLastCalledWith(
      expect.objectContaining({ response: 'ABCDEFGH-JKMNPQRS' }),
    );
    const totp = await startWith(challenge());
    await act(() => totp.current.verify('{"a": 1}'));
    expect(mockPassflow.twoFactor.verifyV2).toHaveBeenLastCalledWith(expect.objectContaining({ response: '{"a": 1}' }));
  });

  it('verify still returns the result for a code answer', async () => {
    const result = await startWith(challenge());
    mockPassflow.twoFactor.verify.mockResolvedValue(verified);
    mockPassflow.twoFactor.verifyV2.mockResolvedValue(verified);

    await act(async () => {
      expect(await result.current.verify('123456')).toEqual(verified);
    });
    expect(result.current.passkeyPhase).toBe('idle');
  });
});
