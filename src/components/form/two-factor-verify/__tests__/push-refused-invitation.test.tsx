import { PassflowError, type TwoFactorChallengeResponse } from '@passflow/core';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const core = vi.hoisted(() => ({ pushStatus: vi.fn(), verifyV2: vi.fn() }));
const passflow = { twoFactor: core };
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => passflow }));
vi.mock('@/hooks/use-login-chrome', () => ({ useLoginChrome: () => ({}) }));

import { TwoFactorPushForm } from '../two-factor-push-form';

const challenge = {
  challenge_id: 'c1',
  method: 'push_webpush',
  number_match: '482190',
  expires_in_seconds: 120,
  expires_at: '',
} as TwoFactorChallengeResponse;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it.each([
  ['error.api.invite.archived', 'This invitation link is invalid or has expired.'],
  ['error.internal', "We couldn't finish your sign-in."],
])('an approved push whose sign-in fails with %s says "%s"', async (id, text) => {
  core.pushStatus.mockResolvedValue({ status: 'approved' });
  core.verifyV2.mockRejectedValue(new PassflowError({ id, message: 'Operator detail', status: 400, location: '', time: '' }));
  render(<TwoFactorPushForm challenge={{ challenge, resend: vi.fn(), isResending: false }} onBackToSignIn={vi.fn()} />);
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(screen.getByRole('alert')).toHaveTextContent(text);
  expect(document.body.textContent).not.toContain('Operator detail');
});
