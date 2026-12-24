import { type Passflow, UpgradeCancelledError } from '@passflow/core';
import { describe, expect, it, vi } from 'vitest';
import type { UseUpgradeResult } from '@/hooks/use-upgrade';
import { challengeError, elevated, refusal } from '@/test/bank-lock-errors';
import { closed, keyBlocked, notConfigured, origin } from '@/test/bank-lock-fixtures';
import { type BankLockFailure, bankLockFailureFrom, bankLockFailureOn, withBankLockStepUp } from '@/utils/bank-lock';

describe('bank-lock failure classification', () => {
  it.each<[string, unknown, BankLockFailure]>([
    ['unconfigured response', refusal(notConfigured, 501), { kind: 'not_configured' }],
    ['origin not allowed', refusal(origin, 400), { kind: 'origin' }],
    ['key only on the Passflow page', refusal('error.banklock.key.hosted_only', 403), { kind: 'origin' }],
    ['step-up challenge', challengeError(keyBlocked, 403), { kind: 'step_up' }],
    ['closed key prompt', Object.assign(new Error('The user cancelled'), { name: 'NotAllowedError' }), { kind: 'ceremony' }],
    ['unsupported key ceremony', new Error('Passkeys are not supported on this platform'), { kind: 'unsupported' }],
    ['identified refusal', refusal(closed, 409), { kind: 'error', id: closed, status: 409 }],
    ['network error', new TypeError('Failed to fetch'), { kind: 'error', status: null, id: null }],
  ])('REQ-7 REQ-10 REQ-11 REQ-12 classifies %s', (_name, error, expected) => {
    expect(bankLockFailureFrom(error)).toEqual(expected);
  });
});

describe('a closed step-up prompt on the hosted login page', () => {
  const passflow = { hostedSession: { state: { status: 'signed-in', session: { sub: 'reader' } } } } as unknown as Passflow;

  it.each([
    ['another person is signed in', 'first', 'person_changed'],
    ['the same person is signed in', 'reader', 'step_up'],
    ['the first person is not known', undefined, 'step_up'],
  ])('when %s', (_name, shownTo, kind) => {
    expect(bankLockFailureOn(passflow, shownTo, new UpgradeCancelledError())).toEqual({ kind });
  });
});

describe('bank-lock call across provider step-up', () => {
  const elevateMock = () => vi.fn<UseUpgradeResult['elevate']>();

  it('REQ-16 returns an unchallenged answer after one call', async () => {
    const call = vi.fn(async () => ({ value: 42 }));
    const elevate = elevateMock();

    await expect(withBankLockStepUp(call, elevate)).resolves.toEqual({ value: 42 });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('REQ-16 reads challenge values from the error and replays exactly once on success', async () => {
    const refused = challengeError(keyBlocked, 403, { acrValues: '3', requiredLevel: 3, maxAge: 170 });
    Object.assign(refused.challenge, { availableFactors: ['totp'], signInRequired: false });
    const call = vi.fn<() => Promise<string>>().mockRejectedValueOnce(refused).mockResolvedValueOnce('server answer');
    const elevate = elevateMock().mockResolvedValue(elevated('success'));

    await expect(withBankLockStepUp(call, elevate)).resolves.toBe('server answer');
    expect(elevate.mock.calls).toEqual([[{ acrValues: '3', maxAge: 170, challenge: refused.challenge }]]);
    expect(elevate.mock.calls[0]?.[0]?.challenge).toBe(refused.challenge);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it.each(['closed', 'failed'] as const)(
    'REQ-17 rejects with the original challenge without replay when the prompt is %s',
    async (outcome) => {
      const error = challengeError(keyBlocked, 403);
      const call = vi.fn<() => Promise<never>>().mockRejectedValue(error);
      const elevate = elevateMock().mockResolvedValue(outcome === 'closed' ? null : elevated('error'));

      await expect(withBankLockStepUp(call, elevate)).rejects.toBe(error);
      expect(call).toHaveBeenCalledTimes(1);
    },
  );

  it('REQ-16 propagates a second refusal without attempting a third request', async () => {
    const first = challengeError(keyBlocked, 403);
    const second = challengeError(keyBlocked, 403, { maxAge: 300 });
    const call = vi.fn<() => Promise<never>>().mockRejectedValueOnce(first).mockRejectedValue(second);
    const elevate = elevateMock().mockResolvedValue(elevated('success'));

    await expect(withBankLockStepUp(call, elevate)).rejects.toBe(second);
    expect(call).toHaveBeenCalledTimes(2);
  });
});
