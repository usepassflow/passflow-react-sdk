import type { BankLockResult } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import {
  bankLockActionLabel,
  bankLockActorLabel,
  bankLockFailureMessage,
  bankLockKeysLoadFailure,
  bankLockRequestLoadFailure,
  bankLockResultLabel,
  bankLockSignersLabel,
  bankLockStateLabel,
  bankLockVetoCountLabel,
  bankLockWaitLabel,
  formatBankLockTime,
} from '@/components/form/bank-lock/labels';
import type { BankLockFailure } from '@/utils/bank-lock';

describe('bank-lock labels', () => {
  it.each([
    ['created', 'Waiting for signatures'],
    ['signing', 'Waiting for the second signature'],
    ['waiting', 'Signed, waiting to run'],
    ['executing', 'Running'],
    ['executed', 'Done'],
    ['vetoed', 'Vetoed'],
    ['cancelled', 'Cancelled'],
    ['expired', 'Expired'],
    ['failed', 'Failed'],
  ] as const)('REQ-2 maps %s to its status line', (state, text) => {
    expect(bankLockStateLabel(state)).toBe(text);
  });

  it('REQ-1 labels the action, request owner, signers and veto count', () => {
    expect(bankLockActionLabel('tenant.delete')).toBe('Delete the tenant');
    expect(bankLockActorLabel({ kind: 'user', email: 'owner@example.test', user_id: 'user-1' })).toBe('owner@example.test');
    expect(bankLockActorLabel({ kind: 'user', user_id: 'user-1' })).toBe('user-1');
    expect(
      bankLockSignersLabel(
        ['a@x.test', 'b@x.test'].map((email) => ({
          email,
          user_id: email,
          aaguid: 'model',
          credential_id: email,
          signed_at: '2026-12-06T10:00:00Z',
        })),
      ),
    ).toBe('a@x.test, b@x.test');
    expect(bankLockVetoCountLabel(0, 1)).toBe('0 of 1');
    expect(bankLockVetoCountLabel(1, 1)).toBe('1 of 1');
    expect(formatBankLockTime('unknown time')).toBe('unknown time');
  });

  it('names a signer without an email by the user id', () => {
    const signer = (user_id: string, email: string) => ({
      email,
      user_id,
      aaguid: 'model',
      credential_id: user_id,
      signed_at: '2026-12-06T10:00:00Z',
    });
    expect(bankLockSignersLabel([signer('user-1', '')])).toBe('user-1');
    expect(bankLockSignersLabel([signer('user-1', ''), signer('user-2', 'two@x.test')])).toBe('user-1, two@x.test');
  });

  it('REQ-1 distinguishes success from a refusal with no reason label', () => {
    expect(bankLockResultLabel('executed', { status: 200, reason: '', error: '' })).toBe('The change was made.');
    const failure = 'error.banklock.execution.refused';
    const result = bankLockResultLabel('failed', { status: 422, reason: '', error: failure });
    expect(result).toContain('422');
    expect(result).toContain(failure);
  });

  it.each([
    ['approver_gone', 'Someone who approved it was blocked or removed, so it did not run.'],
    ['a_later_reason', 'The change failed for a reason this page does not know.'],
    ['', 'The change failed for a reason this page does not know.'],
  ])('says in words why a change failed that no server call refused: %j', (reason, text) => {
    const result = { status: 0, error: '', reason: reason as BankLockResult['reason'] };
    expect(bankLockResultLabel('failed', result)).toBe(text);
  });

  it('REQ-10 does not offer a retry on an unconfigured server', () => {
    const expected = { message: 'Bank lock is not available on this server.', canRetry: false };
    expect(bankLockRequestLoadFailure({ kind: 'not_configured' })).toEqual(expected);
    expect(bankLockKeysLoadFailure({ kind: 'not_configured' })).toEqual(expected);
  });

  it('REQ-1 maps a missing request and permits a retry for ordinary load failures', () => {
    expect(bankLockRequestLoadFailure({ kind: 'error', status: 404, id: 'error.banklock.request.not_found' })).toEqual({
      message: 'Request not found.',
      canRetry: false,
    });
    expect(bankLockRequestLoadFailure({ kind: 'error', status: 404, id: null })).toEqual({
      message: "We couldn't load this request.",
      canRetry: true,
    });
    const offline = { kind: 'error', id: null, status: null } as const;
    expect(bankLockRequestLoadFailure(offline)).toEqual({ message: "We couldn't load this request.", canRetry: true });
    expect(bankLockKeysLoadFailure(offline)).toEqual({ message: "We couldn't load your keys.", canRetry: true });
  });

  it('a server failure says to try again later, for a load and for an action', () => {
    const failure = { kind: 'error', id: 'error.server', status: 500 } as const;
    const message = 'Something went wrong. Try again later.';
    expect(bankLockRequestLoadFailure(failure)).toEqual({ message, canRetry: true });
    expect(bankLockKeysLoadFailure(failure)).toEqual({ message, canRetry: true });
    expect(bankLockFailureMessage(failure)).toBe(message);
  });

  it.each<[BankLockFailure, string]>([
    [{ kind: 'error', id: 'error.banklock.request.closed', status: 409 }, 'This request is closed.'],
    [{ kind: 'error', id: 'error.banklock.key.invalid', status: 400 }, "The key's answer was refused. Try again."],
    [{ kind: 'unsupported' }, 'Security keys are not supported in this browser.'],
    [{ kind: 'ceremony' }, 'The key prompt closed. Try again.'],
    [{ kind: 'error', id: null, status: null }, 'Something went wrong. Try again.'],
  ])('REQ-12 maps failure %j to a single readable alert', (failure, message) => {
    expect(bankLockFailureMessage(failure)).toBe(message);
  });
});

describe('bank-lock wait label', () => {
  it.each([
    [0, 'None'],
    [45, '45 seconds'],
    [60, '1 minute'],
    [3600, '1 hour'],
    [5400, '1 hour 30 minutes'],
    [86_400, '1 day'],
    [90_061, '1 day 1 hour'],
    [172_800, '2 days'],
  ])('%i seconds reads %s', (seconds, text) => {
    expect(bankLockWaitLabel(seconds)).toBe(text);
  });
});
