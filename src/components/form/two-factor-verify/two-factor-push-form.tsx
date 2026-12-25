import { type FC, useEffect, useRef, useState } from 'react';
import { LoginScreen, type LoginScreenAction, type LoginScreenState } from '@/components/ui';
import type { UseTwoFactorChallengeReturn } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { usePushWait } from '@/hooks/use-push-wait';
import {
  pushSignInAgainLabel,
  pushSignInExpiredMessage,
  pushSignInFailedMessage,
  pushSignInRefusedMessage,
  pushSignInResendFailedMessage,
  pushSignInResendingLabel,
  pushSignInResendLabel,
  pushSignInSubtitle,
  pushSignInUnavailableMessage,
} from '@/push/messages/sign-in';
import {
  twoFactorBackToSignInLabel,
  twoFactorRateLimitedMessage,
  twoFactorSigningInAsLabel,
  twoFactorUseAnotherWayLabel,
  twoFactorUseAnotherWayPrompt,
} from '@/utils';
import { twoFactorSignInOverMessage } from '@/utils/auth-error';

import '@/styles/index.css';

export type TwoFactorPushFormProps = {
  /** What `useTwoFactorChallenge` returned; its current challenge is the push request being waited on. */
  challenge: Pick<UseTwoFactorChallengeReturn, 'challenge' | 'resend' | 'isResending'>;
  /** The other browser approved and the sign-in is finished. */
  onSuccess?: () => void;
  /** Opens the other methods. Absent shows no link. */
  onUseAnotherWay?: () => void;
  /** The server ended the sign-in, or locked it for too many attempts. The form still shows why when this is not handled. */
  onEnded?: (type: 'expired' | 'rate_limited') => void;
  /** Starts the sign-in again, the only way on after a refusal. */
  onBackToSignIn: () => void;
  title?: string;
  subtitle?: string;
  /** The server's masked account name for this sign-in. Absent shows no account line. */
  accountHint?: string;
};

/**
 * Finishes a sign-in by approval on another browser: shows the number to type there, waits for the answer, then
 * completes the sign-in. Needs a `@passflow/core` that can read the push status; without it the screen says to use
 * another way.
 */
export const TwoFactorPushForm: FC<TwoFactorPushFormProps> = ({
  challenge: { challenge, resend, isResending },
  onSuccess,
  onUseAnotherWay,
  onEnded,
  onBackToSignIn,
  title = 'Two-Factor Authentication',
  subtitle = pushSignInSubtitle,
  accountHint,
}) => {
  const appChrome = useLoginChrome();
  const { state, retry } = usePushWait(challenge, () => onSuccess?.());
  const [resendFailed, setResendFailed] = useState(false);

  // Once per ending, whatever the caller's callback identity does.
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  useEffect(() => {
    if (state.kind === 'sign-in-over') onEndedRef.current?.('expired');
    if (state.kind === 'rate-limited') onEndedRef.current?.('rate_limited');
  }, [state.kind]);

  const handleResend = async () => {
    setResendFailed(false);
    const result = await resend();
    if (result.ok) return;
    if (result.error.type === 'expired' || result.error.type === 'rate_limited') onEndedRef.current?.(result.error.type);
    else setResendFailed(true);
  };

  const backToSignIn: LoginScreenAction = { label: twoFactorBackToSignInLabel, onClick: onBackToSignIn };
  const useAnotherWay: LoginScreenAction | undefined = onUseAnotherWay
    ? { label: twoFactorUseAnotherWayLabel, onClick: onUseAnotherWay }
    : undefined;

  const screen = ((): LoginScreenState => {
    switch (state.kind) {
      case 'waiting':
      case 'verifying':
        return {
          kind: 'two-factor-push',
          number: state.number,
          secondsLeft: state.secondsLeft,
          phase: state.kind,
          account: accountHint ? { prompt: twoFactorSigningInAsLabel, hint: accountHint } : undefined,
          alternate: onUseAnotherWay
            ? { prompt: twoFactorUseAnotherWayPrompt, label: twoFactorUseAnotherWayLabel, onClick: onUseAnotherWay }
            : undefined,
          secondaryAction: backToSignIn,
          testId: 'two-factor-push',
        };
      case 'refused':
        return {
          kind: 'status',
          tone: 'error',
          message: pushSignInRefusedMessage,
          primaryAction: { label: pushSignInAgainLabel, onClick: onBackToSignIn },
          testId: 'two-factor-push-refused',
        };
      case 'expired':
        return {
          kind: 'status',
          tone: 'info',
          message: pushSignInExpiredMessage,
          error: resendFailed ? pushSignInResendFailedMessage : null,
          primaryAction: {
            label: isResending ? pushSignInResendingLabel : pushSignInResendLabel,
            busy: isResending,
            onClick: () => void handleResend(),
          },
          secondaryAction: useAnotherWay ?? backToSignIn,
          testId: 'two-factor-push-expired',
        };
      case 'unavailable':
        return {
          kind: 'status',
          tone: 'disabled',
          message: pushSignInUnavailableMessage,
          primaryAction: useAnotherWay,
          secondaryAction: backToSignIn,
          testId: 'two-factor-push-unavailable',
        };
      case 'sign-in-over':
        return {
          kind: 'status',
          tone: 'info',
          message: twoFactorSignInOverMessage,
          primaryAction: { label: pushSignInAgainLabel, onClick: onBackToSignIn },
          testId: 'two-factor-push-ended',
        };
      case 'rate-limited':
        return {
          kind: 'status',
          tone: 'error',
          message: twoFactorRateLimitedMessage,
          secondaryAction: backToSignIn,
          testId: 'two-factor-push-failed',
        };
      case 'failed':
        return {
          kind: 'status',
          tone: 'error',
          message: state.message ?? pushSignInFailedMessage,
          recoverable: true,
          onRetry: retry,
          secondaryAction: backToSignIn,
          testId: 'two-factor-push-failed',
        };
    }
  })();

  return <LoginScreen chrome={{ ...appChrome, title, subtitle }} state={screen} />;
};
