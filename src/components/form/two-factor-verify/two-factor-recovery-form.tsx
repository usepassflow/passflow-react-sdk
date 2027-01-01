import type { TwoFactorRecoveryResponse } from '@passflow/core';
import { type FC, useEffect, useRef, useState } from 'react';
import { LoginScreen } from '@/components/ui';
import { useTwoFactorVerify } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import type { TwoFactorEndedType } from '@/types/two-factor-errors';
import {
  endsTwoFactorSignIn,
  getUserFriendlyErrorMessage,
  isTerminalTwoFactorError,
  twoFactorAdminCodeNoTrustMessage,
  twoFactorBackToSignInLabel,
  twoFactorRecoverySubtitle,
  twoFactorSigningInAsLabel,
  twoFactorUseAnotherWayLabel,
  twoFactorUseAnotherWayPrompt,
  twoFactorWrongRecoveryCodeMessage,
} from '@/utils';
import { withoutSpaces } from '@/utils/recovery-code';

import '@/styles/index.css';

type TwoFactorRecoveryFormProps = {
  /** The sign-in is finished. `answer` is what the server answered it with. */
  onSuccess?: (answer: TwoFactorRecoveryResponse) => void;
  onBack?: () => void;
  /** Opens the other methods. Its link takes the place of the authenticator code one. */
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
  subtitle?: string;
  /** A note under the code that does not mark it invalid. The form's own alert takes its place. */
  notice?: string;
  /** Focuses the code field when the form opens. */
  shouldAutoFocus?: boolean;
  /** Label of the "trust this device" option, unticked by default. */
  trustDeviceLabel?: string;
  /** The server's `device_trust_available` for this sign-in. Only `false` hides the option; absent shows it. */
  deviceTrustAvailable?: boolean;
  /** The server's masked account name for this sign-in. Absent shows no account line. */
  accountHint?: string;
};

/** Only a ticked box asks for trust; an unticked one sends no option at all. */
const completionOptions = (trustDevice: boolean) => (trustDevice ? { trustDevice: true } : undefined);

export const TwoFactorRecoveryForm: FC<TwoFactorRecoveryFormProps> = ({
  onSuccess,
  onBack,
  onUseAnotherWay,
  onEnded,
  onBackToSignIn,
  title = 'Use Recovery Code',
  subtitle = twoFactorRecoverySubtitle,
  notice,
  shouldAutoFocus = false,
  trustDeviceLabel = 'Trust this device',
  deviceTrustAvailable,
  accountHint,
}) => {
  const appChrome = useLoginChrome();
  const [code, setCode] = useState('');
  const [trustDevice, setTrustDevice] = useState(false);
  const { useRecoveryCode: redeemRecoveryCode, isLoading, isError, errorDetails, reset } = useTwoFactorVerify();
  const errorType = errorDetails?.type;
  const endedMessage = errorDetails ? getUserFriendlyErrorMessage(errorDetails) : '';

  // Once per error, whatever the caller's callback identity does.
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  useEffect(() => {
    if (endsTwoFactorSignIn(errorType)) onEndedRef.current?.(errorType, endedMessage);
  }, [errorType, endedMessage]);

  const handleCodeChange = (value: string) => {
    reset();
    setCode(withoutSpaces(value.toUpperCase()));
  };

  const handleSubmit = async () => {
    const result = await redeemRecoveryCode(code, completionOptions(trustDevice));
    if (result) onSuccess?.(result);
  };

  const locked = isTerminalTwoFactorError(errorType);
  const errorMessage = errorDetails
    ? errorType === 'invalid_code'
      ? twoFactorWrongRecoveryCodeMessage
      : getUserFriendlyErrorMessage(errorDetails)
    : '';

  return (
    <LoginScreen
      chrome={{ ...appChrome, title, subtitle }}
      state={{
        kind: 'two-factor-code',
        factor: { type: 'recovery', placeholder: 'XXXX-XXXX-XXXX' },
        label: 'Recovery Code',
        code,
        account: accountHint ? { prompt: twoFactorSigningInAsLabel, hint: accountHint } : undefined,
        trustDevice:
          deviceTrustAvailable === false
            ? undefined
            : { label: trustDeviceLabel, checked: trustDevice, onChange: setTrustDevice },
        note: deviceTrustAvailable === false ? undefined : twoFactorAdminCodeNoTrustMessage,
        busy: isLoading,
        canSubmit: code.length >= 8,
        locked,
        alert:
          isError && errorDetails
            ? { message: errorMessage, tone: errorType === 'expired' ? 'info' : 'error' }
            : notice
              ? { message: notice, tone: 'info' }
              : undefined,
        submitLabel: 'Verify',
        busyLabel: 'Verifying…',
        alternate: onUseAnotherWay
          ? { prompt: twoFactorUseAnotherWayPrompt, label: twoFactorUseAnotherWayLabel, onClick: onUseAnotherWay }
          : onBack
            ? { prompt: 'Have your device?', label: 'Use authenticator code', onClick: onBack }
            : undefined,
        secondaryAction: locked && onBackToSignIn ? { label: twoFactorBackToSignInLabel, onClick: onBackToSignIn } : undefined,
        autoFocus: shouldAutoFocus,
        testId: 'two-factor-recovery',
        onCodeChange: handleCodeChange,
        onSubmit: () => void handleSubmit(),
      }}
    />
  );
};
