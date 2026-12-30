import type { TwoFactorVerifyResponseV2 } from '@passflow/core';
import { type FC, useEffect, useRef, useState } from 'react';
import { LoginScreen, type LoginTwoFactorCodeAlert } from '@/components/ui';
import type { UseTwoFactorChallengeReturn } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import type { TwoFactorEndedType, TwoFactorError } from '@/types/two-factor-errors';
import {
  endsTwoFactorSignIn,
  getUserFriendlyErrorMessage,
  isTerminalTwoFactorError,
  sentCodeDigits,
  twoFactorBackToSignInLabel,
  twoFactorCodeExpiredNoResendMessage,
  twoFactorCodeExpiredUseAnotherWayMessage,
  twoFactorCodeSentNote,
  twoFactorResendLabel,
  twoFactorSigningInAsLabel,
  twoFactorUseAnotherWayLabel,
  twoFactorUseAnotherWayPrompt,
  twoFactorWrongSentCodeMessage,
} from '@/utils';

import '@/styles/index.css';

export type TwoFactorSentCodeFormProps = {
  /** What `useTwoFactorChallenge` returned; its current challenge is the emailed or texted code. */
  challenge: Pick<
    UseTwoFactorChallengeReturn,
    'challenge' | 'verify' | 'resend' | 'isLoading' | 'isResending' | 'errorDetails' | 'clearError'
  >;
  /** The sign-in is finished. `answer` is what the server answered it with. */
  onSuccess?: (answer: TwoFactorVerifyResponseV2) => void;
  /** Opens the other methods. Absent shows no link. */
  onUseAnotherWay?: () => void;
  /**
   * The server ended the sign-in, locked it for too many attempts, or refused its invitation. `message` is the text for
   * the user. The form still shows why when this is not handled.
   */
  onEnded?: (type: TwoFactorEndedType, message: string) => void;
  /**
   * The way out once no further code can be taken. After `invitation_refused`, take `invite_token` out of the address
   * first, or the next sign-in is refused again.
   */
  onBackToSignIn?: () => void;
  title?: string;
  /** A note under the code that does not mark it invalid. The form's own alert takes its place. */
  notice?: string;
  /** Label of the "trust this device" option, unticked by default. */
  trustDeviceLabel?: string;
  /** The server's `device_trust_available` for this sign-in. Only `false` hides the option; absent shows it. */
  deviceTrustAvailable?: boolean;
  /** The server's masked account name for this sign-in. Absent shows no account line. */
  accountHint?: string;
};

/** A refused send leaves the code the user has working, so it does not mark the code invalid. */
const alertFor = (error: TwoFactorError): LoginTwoFactorCodeAlert => {
  switch (error.type) {
    case 'invalid_code':
      return { message: twoFactorWrongSentCodeMessage, tone: 'error' };
    case 'expired':
    case 'code_expired':
    case 'sms_quota':
    case 'send_limited':
    case 'send_refused':
      return { message: getUserFriendlyErrorMessage(error), tone: 'info' };
    default:
      return { message: getUserFriendlyErrorMessage(error), tone: 'error' };
  }
};

/**
 * Finishes a sign-in with a code the server emailed or texted. It says where the code went and how long it holds, and
 * sends a new one only when the user asks: opening the form again never sends another.
 */
export const TwoFactorSentCodeForm: FC<TwoFactorSentCodeFormProps> = ({
  challenge: { challenge, verify, resend, isLoading, isResending, errorDetails, clearError },
  onSuccess,
  onUseAnotherWay,
  onEnded,
  onBackToSignIn,
  title = 'Two-Factor Authentication',
  notice,
  trustDeviceLabel = 'Trust this device',
  deviceTrustAvailable,
  accountHint,
}) => {
  const appChrome = useLoginChrome();
  const [code, setCode] = useState('');
  const [trustDevice, setTrustDevice] = useState(false);
  const errorType = errorDetails?.type;
  const challengeId = challenge?.challenge_id;
  const digits = sentCodeDigits(challenge?.code_digits);

  // The server's wait after a refused send, until a new code goes out. Each refusal restarts the countdown from it.
  const [limit, setLimit] = useState<{ refusal: TwoFactorError; seconds: number; count: number } | null>(null);
  if (errorDetails?.type === 'send_limited' && errorDetails.retryAfter && limit?.refusal !== errorDetails) {
    setLimit({ refusal: errorDetails, seconds: errorDetails.retryAfter, count: (limit?.count ?? 0) + 1 });
  }

  // The month's texts are spent, or the server refused the send and names no wait: another send can only be refused, so
  // none is offered.
  const [quotaSpent, setQuotaSpent] = useState(false);
  if ((errorDetails?.type === 'sms_quota' || errorDetails?.type === 'send_refused') && !quotaSpent) setQuotaSpent(true);

  // A new code was sent: the typed one no longer works, and the server's wait is over.
  const [seenChallengeId, setSeenChallengeId] = useState(challengeId);
  if (seenChallengeId !== challengeId) {
    setSeenChallengeId(challengeId);
    setCode('');
    setLimit(null);
    setQuotaSpent(false);
  }

  const endedMessage = errorDetails ? getUserFriendlyErrorMessage(errorDetails) : '';

  // Once per error, whatever the caller's callback identity does.
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  useEffect(() => {
    if (endsTwoFactorSignIn(errorType)) onEndedRef.current?.(errorType, endedMessage);
  }, [errorType, endedMessage]);

  const submit = async (value: string) => {
    const result = await verify(value, trustDevice);
    if (result) onSuccess?.(result);
    // A key typed over a full code would send it again, so a refused code leaves the boxes.
    else setCode('');
  };

  const handleCodeChange = (value: string) => {
    if (errorDetails) clearError();
    setCode(value);
    if (value.length === digits) void submit(value);
  };

  const locked = isTerminalTwoFactorError(errorType);
  const texted = challenge?.method === 'sms_otp';
  // With no resend to press, an expired code points only at what is left.
  const expiredWithoutResend: LoginTwoFactorCodeAlert = {
    message: onUseAnotherWay ? twoFactorCodeExpiredUseAnotherWayMessage : twoFactorCodeExpiredNoResendMessage,
    tone: 'info',
  };
  const alert = errorDetails
    ? errorDetails.type === 'code_expired' && quotaSpent
      ? expiredWithoutResend
      : alertFor(errorDetails)
    : notice
      ? ({ message: notice, tone: 'info' } as const)
      : undefined;

  return (
    <LoginScreen
      chrome={{ ...appChrome, title, subtitle: texted ? 'Enter the code we texted you' : 'Enter the code we emailed you' }}
      state={{
        kind: 'two-factor-code',
        factor: { type: 'sent', digits },
        label: 'Verification code',
        code,
        account: accountHint ? { prompt: twoFactorSigningInAsLabel, hint: accountHint } : undefined,
        trustDevice:
          deviceTrustAvailable === false
            ? undefined
            : { label: trustDeviceLabel, checked: trustDevice, onChange: setTrustDevice },
        note: twoFactorCodeSentNote(challenge?.code_sent_to, challenge?.expires_in_minutes),
        busy: isLoading,
        canSubmit: code.length === digits,
        locked,
        alert,
        submitLabel: 'Verify',
        busyLabel: 'Verifying…',
        alternate: onUseAnotherWay
          ? { prompt: twoFactorUseAnotherWayPrompt, label: twoFactorUseAnotherWayLabel, onClick: onUseAnotherWay }
          : undefined,
        resend:
          locked || quotaSpent
            ? undefined
            : {
                restartKey: limit ? `${challengeId}:limited:${limit.count}` : challengeId,
                cooldownSeconds: limit?.seconds,
                busy: isResending,
                label: twoFactorResendLabel,
                onResend: () => {
                  setCode('');
                  void resend();
                },
              },
        secondaryAction: locked && onBackToSignIn ? { label: twoFactorBackToSignInLabel, onClick: onBackToSignIn } : undefined,
        autoFocus: true,
        testId: 'two-factor-sent-code',
        onCodeChange: handleCodeChange,
        onSubmit: () => void submit(code),
      }}
    />
  );
};
