import { type FC, useState } from 'react';
import { LoginScreen } from '@/components/ui';
import type { TwoFactorCodeFactor, UseRecoveryCodesByCodeReturn } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { twoFactorCodeSentNote, twoFactorResendLabel, twoFactorStepUpDetail, twoFactorStepUpMessage } from '@/utils';
import { getTwoFactorRecoveryCodesScreen } from './setup-screen';

const TITLE = 'Two-Factor Authentication';

type RecoveryCodesByCodeProps = {
  factor: TwoFactorCodeFactor;
  /** The flow, from `useRecoveryCodesByCode`. Its `start` belongs to a press on the setup page. */
  recovery: UseRecoveryCodesByCodeReturn;
  /** The user saved the new codes. */
  onComplete?: (recoveryCodes: string[]) => void;
};

/**
 * Recovery codes for a user who signs in with an emailed or texted code, once a code was asked for: a code to that
 * address proves the user, then the new codes show once. A session without a stronger factor is told to sign in with
 * one first. Renders nothing before a code was asked for.
 */
export const RecoveryCodesByCode: FC<RecoveryCodesByCodeProps> = ({ factor, recovery, onComplete }) => {
  const { phase, sentTo, codeDigits, setupId, codes, busy, resending, canResend, error, start, complete, clearError, done } =
    recovery;
  const [code, setCode] = useState('');
  const appChrome = useLoginChrome();
  const texted = factor.via === 'sms_otp';

  // A new code was sent: the typed one no longer works.
  const [seenSetupId, setSeenSetupId] = useState(setupId);
  if (seenSetupId !== setupId) {
    setSeenSetupId(setupId);
    setCode('');
  }

  // A key typed over a full code would send it again, so a refused code leaves the boxes. A refused resend keeps it.
  const [wasBusy, setWasBusy] = useState(busy);
  if (wasBusy !== busy) {
    setWasBusy(busy);
    if (!busy && error) setCode('');
  }

  if (phase === 'codes') {
    const codesScreen = getTwoFactorRecoveryCodesScreen({
      codes,
      via: factor.via,
      busy: false,
      onContinue: () => {
        onComplete?.(codes);
        done();
      },
    });
    return <LoginScreen {...codesScreen} chrome={{ ...appChrome, ...codesScreen.chrome }} />;
  }

  if (phase === 'step_up') {
    return (
      <LoginScreen
        chrome={{ ...appChrome, title: TITLE }}
        state={{
          kind: 'status',
          tone: 'info',
          message: twoFactorStepUpMessage,
          detail: twoFactorStepUpDetail,
          testId: 'two-factor-recovery-by-code-step-up',
          secondaryAction: { label: 'Back', onClick: done },
        }}
      />
    );
  }

  if (phase !== 'code') return null;

  const handleCodeChange = (value: string) => {
    if (error) clearError();
    setCode(value);
    if (value.length === codeDigits) void complete(value);
  };
  return (
    <LoginScreen
      chrome={{
        ...appChrome,
        title: 'Get Recovery Codes',
        subtitle: texted ? 'Enter the code we texted you' : 'Enter the code we emailed you',
      }}
      state={{
        kind: 'two-factor-code',
        factor: { type: 'sent', digits: codeDigits },
        label: 'Verification code',
        code,
        note: twoFactorCodeSentNote(sentTo ?? undefined),
        busy,
        canSubmit: code.length === codeDigits,
        alert: error ? { message: error, tone: 'error' } : undefined,
        submitLabel: 'Confirm',
        busyLabel: 'Confirming…',
        resend: canResend
          ? {
              restartKey: setupId ?? undefined,
              busy: resending,
              label: twoFactorResendLabel,
              onResend: () => {
                setCode('');
                void start();
              },
            }
          : undefined,
        secondaryAction: { label: 'Cancel', onClick: done },
        autoFocus: true,
        testId: 'two-factor-recovery-by-code',
        onCodeChange: handleCodeChange,
        onSubmit: () => void complete(code),
      }}
    />
  );
};
