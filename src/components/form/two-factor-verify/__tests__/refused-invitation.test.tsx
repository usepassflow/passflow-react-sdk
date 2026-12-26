import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const text = 'This invitation link is invalid or has expired.';
const errorDetails = { type: 'invitation_refused', message: text, isRecoverable: true } as const;

vi.mock('@/hooks', () => ({
  usePassflow: () => ({ getTotpDigits: () => 6 }),
  useTwoFactorVerify: () => ({ verify: vi.fn(), useRecoveryCode: vi.fn(), reset: vi.fn(), isError: true, errorDetails }),
}));

import { TwoFactorPasskeyForm, TwoFactorRecoveryForm, TwoFactorSentCodeForm, TwoFactorVerifyForm } from '..';

const onEnded = vi.fn();
const onBackToSignIn = vi.fn();
const props = { onEnded, onBackToSignIn, onUseAnotherWay: vi.fn() };
const challenge = {
  challenge: { challenge_id: 'c1', method: 'email_otp', expires_at: '' },
  errorDetails,
  passkeyPhase: 'idle',
} as never;

describe('a refused invitation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['verify', <TwoFactorVerifyForm key='verify' {...props} />],
    ['recovery', <TwoFactorRecoveryForm key='recovery' {...props} />],
    ['sent code', <TwoFactorSentCodeForm key='sent' {...props} challenge={challenge} />],
    ['passkey', <TwoFactorPasskeyForm key='passkey' {...props} challenge={challenge} />],
  ])('locks the %s form, shows the text and the way back, and reports the end once', async (_name, form) => {
    const { rerender } = render(form);
    rerender(form);
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Back to sign in']);
    expect(onEnded.mock.calls).toEqual([['invitation_refused', text]]);
    await userEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(onBackToSignIn).toHaveBeenCalledTimes(1);
  });
});
