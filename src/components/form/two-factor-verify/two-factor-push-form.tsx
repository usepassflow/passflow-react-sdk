import type { TwoFactorVerifyResponseV2 } from '@passflow/core';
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
import type { TwoFactorEndedType } from '@/types/two-factor-errors';
import {
  endsTwoFactorSignIn,
  getUserFriendlyErrorMessage,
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
  /** The other browser approved and the sign-in is finished. `answer` is what the server answered it with. */
  onSuccess?: (answer: TwoFactorVerifyResponseV2) => void;
  /** Opens the other methods. Absent shows no link. */
  onUseAnotherWay?: () => void;
  /**
   * The server ended the sign-in, locked it for too many attempts, or refused its invitation. A refusal by the app also
   * comes as `invitation_refused`. `message` is the text for the user. The form still shows why when this is not handled.
   */
  onEnded?: (type: TwoFactorEndedType, message: string) => void;
  /**
   * Starts the sign-in again, the only way on after a refusal. After `invitation_refused`, take `invite_token` out of the
   * address first, or the next sign-in is refused again.
   */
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
  const { state, retry } = usePushWait(challenge, (answer) => onSuccess?.(answer));
  const [resendFailed, setResendFailed] = useState(false);
  // A resend that ended the sign-in, for the challenge it was asked for: a new challenge starts clean.
  const [resendEnd, setResendEnd] = useState<{ challengeId?: string; type: TwoFactorEndedType; message: string }>();
  const endedByResend = resendEnd?.challengeId === challenge?.challenge_id ? resendEnd : undefined;
  // No retry can succeed: a resend ended the sign-in, or the verify was refused for the invitation or by the app.
  const endedType = endedByResend?.type ?? 'invitation_refused';
  const endedMessage = endedByResend?.message ?? (state.kind === 'failed' ? state.message : undefined);

  const overMessage = state.kind === 'sign-in-over' ? (state.message ?? twoFactorSignInOverMessage) : undefined;

  // Once per ending, whatever the caller's callback identity does.
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  useEffect(() => {
    if (overMessage !== undefined) onEndedRef.current?.('expired', overMessage);
    if (state.kind === 'rate-limited') onEndedRef.current?.('rate_limited', twoFactorRateLimitedMessage);
    if (endedMessage !== undefined) onEndedRef.current?.(endedType, endedMessage);
  }, [state.kind, overMessage, endedType, endedMessage]);

  const handleResend = async () => {
    setResendFailed(false);
    const result = await resend();
    if (result.ok) return;
    const { type } = result.error;
    if (endsTwoFactorSignIn(type)) {
      setResendEnd({ challengeId: challenge?.challenge_id, type, message: getUserFriendlyErrorMessage(result.error) });
    } else setResendFailed(true);
  };

  const backToSignIn: LoginScreenAction = { label: twoFactorBackToSignInLabel, onClick: onBackToSignIn };
  const useAnotherWay: LoginScreenAction | undefined = onUseAnotherWay
    ? { label: twoFactorUseAnotherWayLabel, onClick: onUseAnotherWay }
    : undefined;

  const screen = ((): LoginScreenState => {
    if (endedMessage !== undefined) {
      return {
        kind: 'status',
        tone: 'error',
        message: endedMessage,
        secondaryAction: backToSignIn,
        testId: 'two-factor-push-failed',
      };
    }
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
          message: state.message ?? twoFactorSignInOverMessage,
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
          message: pushSignInFailedMessage,
          recoverable: true,
          onRetry: retry,
          secondaryAction: backToSignIn,
          testId: 'two-factor-push-failed',
        };
    }
  })();

  return <LoginScreen chrome={{ ...appChrome, title, subtitle }} state={screen} />;
};
