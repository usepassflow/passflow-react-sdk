import type { TwoFactorVerifyResponse } from '@passflow/core';
import { type FC, useEffect, useRef, useState } from 'react';
import { LoginScreen } from '@/components/ui';
import { withHydration } from '@/hocs/with-hydration';
import { usePassflow, useTwoFactorVerify } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import type { TwoFactorEndedType } from '@/types/two-factor-errors';
import {
  endsTwoFactorSignIn,
  getUserFriendlyErrorMessage,
  isTerminalTwoFactorError,
  twoFactorBackToSignInLabel,
  twoFactorSigningInAsLabel,
  twoFactorUseAnotherWayLabel,
  twoFactorUseAnotherWayPrompt,
} from '@/utils';

import '@/styles/index.css';

type TwoFactorVerifyFormProps = {
  /** The sign-in is finished. `answer` is what the server answered the code with. */
  onSuccess?: (answer: TwoFactorVerifyResponse) => void;
  onUseRecovery?: () => void;
  /** Opens the other methods. Its link takes the place of the recovery code one. */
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
  numInputs?: number;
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

const TwoFactorVerifyFormScreen: FC<TwoFactorVerifyFormProps> = ({
  onSuccess,
  onUseRecovery,
  onUseAnotherWay,
  onEnded,
  onBackToSignIn,
  title = 'Two-Factor Authentication',
  subtitle,
  notice,
  numInputs,
  shouldAutoFocus = true,
  trustDeviceLabel = 'Trust this device',
  deviceTrustAvailable,
  accountHint,
}) => {
  const appChrome = useLoginChrome();
  const [code, setCode] = useState('');
  const [trustDevice, setTrustDevice] = useState(false);
  const passflow = usePassflow();
  const { verify, isLoading, isError, errorDetails, reset } = useTwoFactorVerify();
  const errorType = errorDetails?.type;

  // An explicit numInputs wins; otherwise core's digit count for the pending sign-in.
  const totpDigits = numInputs ?? passflow.getTotpDigits();

  // Compute subtitle dynamically based on totpDigits
  const computedSubtitle = subtitle ?? `Enter the ${totpDigits}-digit code from your authenticator app`;

  const endedMessage = errorDetails ? getUserFriendlyErrorMessage(errorDetails) : '';

  // Once per error, whatever the caller's callback identity does.
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  useEffect(() => {
    if (endsTwoFactorSignIn(errorType)) onEndedRef.current?.(errorType, endedMessage);
  }, [errorType, endedMessage]);

  const submit = async (value: string) => {
    const result = await verify(value, completionOptions(trustDevice));
    if (result) onSuccess?.(result);
    // A key typed over a full code would send it again, so a refused code leaves the boxes.
    else setCode('');
  };

  // Auto-submit when code is complete
  const handleCodeChange = (value: string) => {
    reset();
    setCode(value);
    if (value.length === totpDigits) void submit(value);
  };

  const locked = isTerminalTwoFactorError(errorType);

  return (
    <LoginScreen
      chrome={{ ...appChrome, title, subtitle: computedSubtitle }}
      state={{
        kind: 'two-factor-code',
        factor: { type: 'totp', digits: totpDigits },
        label: 'Verification code',
        code,
        account: accountHint ? { prompt: twoFactorSigningInAsLabel, hint: accountHint } : undefined,
        trustDevice:
          deviceTrustAvailable === false
            ? undefined
            : { label: trustDeviceLabel, checked: trustDevice, onChange: setTrustDevice },
        busy: isLoading,
        canSubmit: code.length === totpDigits,
        locked,
        alert:
          isError && errorDetails
            ? { message: getUserFriendlyErrorMessage(errorDetails), tone: errorType === 'expired' ? 'info' : 'error' }
            : notice
              ? { message: notice, tone: 'info' }
              : undefined,
        submitLabel: 'Verify',
        busyLabel: 'Verifying…',
        alternate: onUseAnotherWay
          ? { prompt: twoFactorUseAnotherWayPrompt, label: twoFactorUseAnotherWayLabel, onClick: onUseAnotherWay }
          : onUseRecovery
            ? { prompt: 'Lost your device?', label: 'Use recovery code', onClick: onUseRecovery }
            : undefined,
        secondaryAction: locked && onBackToSignIn ? { label: twoFactorBackToSignInLabel, onClick: onBackToSignIn } : undefined,
        autoFocus: shouldAutoFocus,
        testId: 'two-factor-verify',
        onCodeChange: handleCodeChange,
        onSubmit: () => void submit(code),
      }}
    />
  );
};

export const TwoFactorVerifyForm = withHydration(TwoFactorVerifyFormScreen);
