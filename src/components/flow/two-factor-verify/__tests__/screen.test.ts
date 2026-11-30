import { describe, expect, it, vi } from 'vitest';
import { getTwoFactorChallengeScreenProps, type TwoFactorChallengeStep } from '../screen';

const options = () => ({
  offeredMethods: ['passkey', 'recovery_codes'] as const,
  onRetry: vi.fn(),
  onSelect: vi.fn(),
  onBack: vi.fn(),
  onBackToSignIn: vi.fn(),
});

const stateFor = (step: TwoFactorChallengeStep, props = options()) => getTwoFactorChallengeScreenProps(step, props)?.state;

describe('REQ-9 REQ-14 challenge screen mapping', () => {
  it('shows a working status while requesting the challenge', () => {
    expect(stateFor({ kind: 'challenging' })).toMatchObject({ kind: 'status', tone: 'working' });
  });

  it('delegates the answer to the method form, including after a limited switch', () => {
    expect(getTwoFactorChallengeScreenProps({ kind: 'answer', notice: 'A switch was refused' }, options())).toBeNull();
  });

  it('maps not-enabled to a terminal status and a sign-in action', () => {
    const props = options();
    const state = stateFor({ kind: 'not_enabled' }, props);
    expect(state).toMatchObject({ kind: 'status', testId: 'two-factor-not-enabled' });
    if (state?.kind !== 'status') throw new Error('Expected terminal status');
    expect([state.primaryAction, state.secondaryAction]).toContainEqual(expect.objectContaining({ label: 'Back to sign in' }));
  });

  it('maps a failed request to the read-failed screen', () => {
    expect(stateFor({ kind: 'failed' })).toMatchObject({ kind: 'status', testId: 'two-factor-read-failed' });
  });

  it('keeps option order, busy row, error and Back in the picker', () => {
    const props = options();
    const error = 'Something went wrong. Try again.';
    const state = stateFor({ kind: 'choosing', busyId: 'passkey', error }, props);
    expect(state).toMatchObject({
      kind: 'two-factor-methods',
      testId: 'two-factor-methods',
      label: 'Other ways to sign in',
      options: [{ id: 'passkey' }, { id: 'recovery_codes' }],
      busyId: 'passkey',
      error,
      secondaryAction: { label: 'Back' },
      onSelect: expect.any(Function),
    });
  });

  it('shows unavailable instead of a picker without options', () => {
    const state = getTwoFactorChallengeScreenProps({ kind: 'choosing' }, { ...options(), offeredMethods: [] })?.state;
    expect(state).toMatchObject({ kind: 'status', testId: 'two-factor-unavailable' });
  });
});
