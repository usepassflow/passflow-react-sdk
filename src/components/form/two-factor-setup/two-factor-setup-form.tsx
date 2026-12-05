import { type FC, useEffect, useRef } from 'react';
import { LoginScreen, type LoginScreenAction, type LoginScreenProps } from '@/components/ui';
import { useRecoveryCodesByCode, useTwoFactorSetup } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { twoFactorBackToSignInLabel, twoFactorGetRecoveryCodesLabel } from '@/utils';
import { RecoveryCodesByCode } from './recovery-codes-by-code';
import {
  getTwoFactorRecoveryCodesScreen,
  getTwoFactorSetupCodeScreen,
  getTwoFactorSetupEnrolledScreen,
  getTwoFactorSetupReplaceStartScreen,
  getTwoFactorSetupStartScreen,
} from './setup-screen';

import '@/styles/index.css';

type TwoFactorSetupFormProps = {
  onComplete?: (recoveryCodes: string[]) => void;
  /** The way out of the first step only. */
  onCancel?: () => void;
  /** The way out of the first step and the code step, labelled Back to sign in. */
  onBackToSignIn?: () => void;
  numInputs?: number;
};

export const TwoFactorSetupForm: FC<TwoFactorSetupFormProps> = ({ onComplete, onCancel, onBackToSignIn, numInputs }) => {
  const {
    setupData,
    recoveryCodes,
    step,
    beginSetup,
    confirmSetup,
    finish,
    isLoading,
    isError,
    error,
    isReplacement,
    codeFactor,
  } = useTwoFactorSetup();
  // Called on every render, as hooks must be; only a user with a code factor is offered it.
  const recovery = useRecoveryCodesByCode(codeFactor?.via ?? 'email_otp');
  const appChrome = useLoginChrome();
  // The step's own title and subtitle win over the app's look.
  const renderScreen = (screen: LoginScreenProps) => <LoginScreen {...screen} chrome={{ ...appChrome, ...screen.chrome }} />;
  const shownError = isError ? error : null;
  const backToSignIn: LoginScreenAction | undefined = onBackToSignIn
    ? { label: twoFactorBackToSignInLabel, onClick: onBackToSignIn }
    : undefined;
  const cancel: LoginScreenAction | undefined = onCancel ? { label: 'Cancel', onClick: onCancel } : undefined;

  const handleComplete = () => {
    // A caller that gets `onComplete` owns the next step: its session may be gone, so the form stays on the codes.
    if (onComplete) onComplete(recoveryCodes);
    else finish();
  };

  // No codes to save: the codes screen is skipped.
  const skipsCodes = step === 'complete' && recoveryCodes.length === 0;
  const skipCodesRef = useRef(handleComplete);
  skipCodesRef.current = handleComplete;
  useEffect(() => {
    if (skipsCodes) skipCodesRef.current();
  }, [skipsCodes]);

  if (codeFactor && recovery.phase !== 'offer') {
    return <RecoveryCodesByCode factor={codeFactor} recovery={recovery} onComplete={onComplete} />;
  }

  if (step === 'enrolled' || skipsCodes) return renderScreen(getTwoFactorSetupEnrolledScreen());

  if (step === 'idle' || step === 'checking') {
    // A link that replaces the user's authenticator has its own wording; the step itself is the same.
    const getStartScreen = isReplacement ? getTwoFactorSetupReplaceStartScreen : getTwoFactorSetupStartScreen;
    return renderScreen(
      getStartScreen({
        busy: isLoading || step === 'checking' || recovery.busy,
        error: shownError ?? recovery.error,
        secondaryAction: backToSignIn ?? cancel,
        otherAction: codeFactor
          ? {
              label: recovery.busy ? 'Sending code...' : twoFactorGetRecoveryCodesLabel,
              onClick: () => void recovery.start(),
            }
          : undefined,
        onStart: () => {
          recovery.clearError();
          void beginSetup();
        },
      }),
    );
  }

  if (step === 'setup' && setupData) {
    return renderScreen(
      getTwoFactorSetupCodeScreen({
        data: setupData,
        fallbackDigits: numInputs,
        busy: isLoading,
        error: shownError,
        secondaryAction: backToSignIn,
        onSubmit: (code) => void confirmSetup(code),
      }),
    );
  }

  if (step === 'complete') {
    return renderScreen(getTwoFactorRecoveryCodesScreen({ codes: recoveryCodes, busy: false, onContinue: handleComplete }));
  }

  return null;
};
