import type { TwoFactorVerifyResponseV2 } from '@passflow/core';
import { type FC, useEffect, useRef, useState } from 'react';
import { LoginScreen, type LoginTwoFactorCodeAlert } from '@/components/ui';
import type { UseTwoFactorChallengeReturn } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import type { TwoFactorEndedType } from '@/types/two-factor-errors';
import {
  endsTwoFactorSignIn,
  getUserFriendlyErrorMessage,
  isTerminalTwoFactorError,
  twoFactorBackToSignInLabel,
  twoFactorPasskeyNotUsedMessage,
  twoFactorPasskeyPromptingLabel,
  twoFactorPasskeyRejectedMessage,
  twoFactorPasskeySubtitle,
  twoFactorSigningInAsLabel,
  twoFactorUseAnotherWayLabel,
  twoFactorUseAnotherWayPrompt,
  twoFactorUsePasskeyLabel,
} from '@/utils';

import '@/styles/index.css';

export type TwoFactorPasskeyFormProps = {
  /** What `useTwoFactorChallenge` returned; its current challenge is the one the passkey answers. */
  challenge: Pick<UseTwoFactorChallengeReturn, 'verifyPasskey' | 'passkeyPhase' | 'cancelled' | 'errorDetails'>;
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
   * The way out once the passkey cannot be used any more. After `invitation_refused`, take `invite_token` out of the
   * address first, or the next sign-in is refused again.
   */
  onBackToSignIn?: () => void;
  title?: string;
  subtitle?: string;
  /** A note under the form. The form's own alert takes its place. */
  notice?: string;
  /** Label of the "trust this device" option, unticked by default. */
  trustDeviceLabel?: string;
  /** The server's `device_trust_available` for this sign-in. Only `false` hides the option; absent shows it. */
  deviceTrustAvailable?: boolean;
  /** The server's masked account name for this sign-in. Absent shows no account line. */
  accountHint?: string;
};

/** Finishes a sign-in with a passkey as the second factor. The browser prompt opens on a press, never by itself. */
export const TwoFactorPasskeyForm: FC<TwoFactorPasskeyFormProps> = ({
  challenge: { verifyPasskey, passkeyPhase, cancelled, errorDetails },
  onSuccess,
  onUseAnotherWay,
  onEnded,
  onBackToSignIn,
  title = 'Two-Factor Authentication',
  subtitle = twoFactorPasskeySubtitle,
  notice,
  trustDeviceLabel = 'Trust this device',
  deviceTrustAvailable,
  accountHint,
}) => {
  const appChrome = useLoginChrome();
  const [trustDevice, setTrustDevice] = useState(false);
  const errorType = errorDetails?.type;
  const endedMessage = errorDetails ? getUserFriendlyErrorMessage(errorDetails) : '';

  // Once per error, whatever the caller's callback identity does.
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  useEffect(() => {
    if (endsTwoFactorSignIn(errorType)) onEndedRef.current?.(errorType, endedMessage);
  }, [errorType, endedMessage]);

  const handleAction = async () => {
    const result = await verifyPasskey(trustDevice ? { trustDevice: true } : undefined);
    if (result) onSuccess?.(result);
  };

  const alert = ((): LoginTwoFactorCodeAlert | undefined => {
    if (errorDetails) {
      return {
        message: errorType === 'invalid_code' ? twoFactorPasskeyRejectedMessage : getUserFriendlyErrorMessage(errorDetails),
        tone: errorType === 'expired' ? 'info' : 'error',
      };
    }
    if (cancelled) return { message: twoFactorPasskeyNotUsedMessage, tone: 'error' };
    return notice ? { message: notice, tone: 'info' } : undefined;
  })();

  const locked = isTerminalTwoFactorError(errorType);

  return (
    <LoginScreen
      chrome={{ ...appChrome, title, subtitle }}
      state={{
        kind: 'two-factor-passkey',
        account: accountHint ? { prompt: twoFactorSigningInAsLabel, hint: accountHint } : undefined,
        trustDevice:
          deviceTrustAvailable === false
            ? undefined
            : { label: trustDeviceLabel, checked: trustDevice, onChange: setTrustDevice },
        phase: passkeyPhase,
        locked,
        alert,
        actionLabel: twoFactorUsePasskeyLabel,
        busyLabel: passkeyPhase === 'verifying' ? 'Verifying…' : twoFactorPasskeyPromptingLabel,
        alternate: onUseAnotherWay
          ? { prompt: twoFactorUseAnotherWayPrompt, label: twoFactorUseAnotherWayLabel, onClick: onUseAnotherWay }
          : undefined,
        secondaryAction: locked && onBackToSignIn ? { label: twoFactorBackToSignInLabel, onClick: onBackToSignIn } : undefined,
        autoFocus: true,
        testId: 'two-factor-passkey',
        onAction: () => void handleAction(),
      }}
    />
  );
};
