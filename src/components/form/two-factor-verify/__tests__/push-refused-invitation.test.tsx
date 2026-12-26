import { PassflowError, type TwoFactorChallengeResponse } from '@passflow/core';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const core = vi.hoisted(() => ({ pushStatus: vi.fn(), verifyV2: vi.fn() }));
const passflow = { twoFactor: core };
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => passflow }));
vi.mock('@/hooks/use-login-chrome', () => ({ useLoginChrome: () => ({}) }));

import { classifyTwoFactorError } from '@/utils/classify-two-factor-error';
import { TwoFactorPushForm } from '../two-factor-push-form';

const challenge = {
  challenge_id: 'c1',
  method: 'push_webpush',
  number_match: '482190',
  expires_in_seconds: 120,
  expires_at: '',
} as TwoFactorChallengeResponse;

const text = 'This invitation link is invalid or has expired.';
const refused = () =>
  new PassflowError({ id: 'error.api.invite.archived', message: 'Operator detail', status: 400, location: '', time: '' });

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

it('an approved push with a refused invitation offers only the way back, and reports the end once', async () => {
  const onEnded = vi.fn();
  core.pushStatus.mockResolvedValue({ status: 'approved' });
  core.verifyV2.mockRejectedValue(refused());
  render(
    <TwoFactorPushForm
      challenge={{ challenge, resend: vi.fn(), isResending: false }}
      onEnded={onEnded}
      onUseAnotherWay={vi.fn()}
      onBackToSignIn={vi.fn()}
    />,
  );
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Back to sign in']);
  expect(onEnded.mock.calls).toEqual([['invitation_refused', text]]);
});

it('a new request refused for the invitation ends the same way', async () => {
  const onEnded = vi.fn();
  core.pushStatus.mockRejectedValue(
    new PassflowError({ id: 'error.2fa.push.expired', message: '', status: 401, location: '', time: '' }),
  );
  const resend = vi.fn().mockResolvedValue({ ok: false, error: classifyTwoFactorError(refused()) });
  render(
    <TwoFactorPushForm challenge={{ challenge, resend, isResending: false }} onEnded={onEnded} onBackToSignIn={vi.fn()} />,
  );
  await act(() => vi.advanceTimersByTimeAsync(2000));
  await act(async () => screen.getByRole('button', { name: 'Send a new request' }).click());
  expect(screen.getByRole('alert')).toHaveTextContent(text);
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Back to sign in']);
  expect(onEnded.mock.calls).toEqual([['invitation_refused', text]]);
});

it.each([
  ['error.tfa.token.invalid', 401, 'expired', 'Your sign-in has ended. Sign in again.'],
  ['error.2fa.rate_limit_exceeded', 401, 'rate_limited', 'Too many attempts. Sign in again later.'],
])(
  'a new request that ends the sign-in with %s says why, also when the app does nothing',
  async (id, status, type, message) => {
    const onEnded = vi.fn();
    core.pushStatus.mockRejectedValue(
      new PassflowError({ id: 'error.2fa.push.expired', message: '', status: 401, location: '', time: '' }),
    );
    const error = classifyTwoFactorError(new PassflowError({ id, message: 'Operator detail', status, location: '', time: '' }));
    render(
      <TwoFactorPushForm
        challenge={{ challenge, resend: vi.fn().mockResolvedValue({ ok: false, error }), isResending: false }}
        onEnded={onEnded}
        onBackToSignIn={vi.fn()}
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(2000));
    await act(async () => screen.getByRole('button', { name: 'Send a new request' }).click());
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Back to sign in']);
    expect(onEnded.mock.calls).toEqual([[type, message]]);
  },
);

it('a new challenge in the same form does not keep the refusal of the one before', async () => {
  const onEnded = vi.fn();
  const onSuccess = vi.fn();
  core.pushStatus.mockRejectedValueOnce(
    new PassflowError({ id: 'error.2fa.push.expired', message: '', status: 401, location: '', time: '' }),
  );
  const resend = vi.fn().mockResolvedValue({ ok: false, error: classifyTwoFactorError(refused()) });
  const form = (current: TwoFactorChallengeResponse) => (
    <TwoFactorPushForm
      challenge={{ challenge: current, resend, isResending: false }}
      onEnded={onEnded}
      onSuccess={onSuccess}
      onBackToSignIn={vi.fn()}
    />
  );
  const { rerender } = render(form(challenge));
  await act(() => vi.advanceTimersByTimeAsync(2000));
  await act(async () => screen.getByRole('button', { name: 'Send a new request' }).click());
  // The same challenge in a new object is still refused.
  rerender(form({ ...challenge }));
  expect(screen.getByRole('alert')).toHaveTextContent(text);

  core.pushStatus.mockResolvedValue({ status: 'approved' });
  core.verifyV2.mockResolvedValue({});
  rerender(form({ ...challenge, challenge_id: 'c2', number_match: '135790' }));
  expect(screen.queryByText(text)).toBeNull();
  expect(screen.getByTestId('two-factor-push')).toHaveTextContent(/135\s?790/);
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(onSuccess).toHaveBeenCalledTimes(1);
  expect(onEnded.mock.calls).toEqual([['invitation_refused', text]]);
});
