import { type FC, useState } from 'react';
import { LoginScreen, type LoginScreenAction } from '@/components/ui';
import { type TwoFactorCodeFactor, useRecoveryCodesByCode } from '@/hooks';
import { twoFactorCodeSentNote, twoFactorResendLabel } from '@/utils';
import { getTwoFactorRecoveryCodesScreen } from './setup-screen';

const TITLE = 'Two-Factor Authentication';
const CODE_DIGITS = 6;

type RecoveryCodesByCodeProps = {
  factor: TwoFactorCodeFactor;
  /** Shown beside the first step. */
  secondaryAction?: LoginScreenAction;
  /** The user saved the new codes. */
  onComplete?: (recoveryCodes: string[]) => void;
};

/**
 * Recovery codes for a user who signs in with an emailed or texted code: a code to that address proves the user, then
 * the new codes show once. A session below level 2 is asked to sign in again with the second factor first.
 */
export const RecoveryCodesByCode: FC<RecoveryCodesByCodeProps> = ({ factor, secondaryAction, onComplete }) => {
  const { phase, sentTo, setupId, codes, busy, resending, error, start, complete, clearError, done } = useRecoveryCodesByCode(
    factor.via,
  );
  const [code, setCode] = useState('');
  const texted = factor.via === 'sms_otp';

  // A new code was sent: the typed one no longer works.
  const [seenSetupId, setSeenSetupId] = useState(setupId);
  if (seenSetupId !== setupId) {
    setSeenSetupId(setupId);
    setCode('');
  }

  if (phase === 'codes') {
    return (
      <LoginScreen
        {...getTwoFactorRecoveryCodesScreen({
          codes,
          busy: false,
          onContinue: () => {
            onComplete?.(codes);
            done();
          },
        })}
      />
    );
  }

  if (phase === 'step_up') {
    return (
      <LoginScreen
        chrome={{ title: TITLE }}
        state={{
          kind: 'status',
          tone: 'info',
          message: 'Sign in again with your second factor first.',
          detail: 'Recovery codes need a recent sign-in with your second factor. Sign out, sign in again, then come back here.',
          testId: 'two-factor-recovery-by-code-step-up',
          secondaryAction: { label: 'Back', onClick: done },
        }}
      />
    );
  }

  if (phase === 'code') {
    const handleCodeChange = (value: string) => {
      if (error) clearError();
      setCode(value);
      if (value.length === CODE_DIGITS) void complete(value);
    };
    return (
      <LoginScreen
        chrome={{
          title: 'Get Recovery Codes',
          subtitle: texted ? 'Enter the code we texted you' : 'Enter the code we emailed you',
        }}
        state={{
          kind: 'two-factor-code',
          factor: { type: 'sent', digits: CODE_DIGITS },
          label: 'Verification code',
          code,
          note: twoFactorCodeSentNote(sentTo ?? undefined),
          busy,
          canSubmit: code.length === CODE_DIGITS,
          alert: error ? { message: error, tone: 'error' } : undefined,
          submitLabel: 'Confirm',
          busyLabel: 'Confirming...',
          resend: {
            restartKey: setupId ?? undefined,
            busy: resending,
            label: twoFactorResendLabel,
            onResend: () => {
              setCode('');
              void start();
            },
          },
          secondaryAction: { label: 'Cancel', onClick: done },
          autoFocus: true,
          testId: 'two-factor-recovery-by-code',
          onCodeChange: handleCodeChange,
          onSubmit: () => void complete(code),
        }}
      />
    );
  }

  const where = factor.hint ?? (texted ? 'your phone' : 'your email');
  return (
    <LoginScreen
      chrome={{ title: TITLE }}
      state={{
        kind: 'status',
        tone: 'success',
        message: 'Two-factor authentication is on for your account.',
        detail: `You will be asked for a code sent to ${where} when you sign in. Recovery codes let you sign in if you can't get it.`,
        error,
        testId: 'two-factor-recovery-by-code-offer',
        primaryAction: { label: busy ? 'Sending code...' : 'Get recovery codes', busy, onClick: () => void start() },
        secondaryAction,
      }}
    />
  );
};
