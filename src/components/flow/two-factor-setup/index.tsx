import type { FC } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TwoFactorSetupForm } from '@/components/form/two-factor-setup';
import { routes, useSearchSource } from '@/context';
import { withHydration } from '@/hocs/with-hydration';
import { useNavigation, usePassflow } from '@/hooks';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useLeaveStep } from '@/hooks/use-leave-step';
import type { SuccessAuthRedirect } from '@/types';
import { signInSearch, TwoFactorLoopPrevention } from '@/utils';

import '@/styles/index.css';

export type TwoFactorSetupFlowProps = {
  successAuthRedirect?: SuccessAuthRedirect;
  twoFactorVerifyPath?: string;
  signInPath?: string;
};

const TwoFactorSetupFlowScreen: FC<TwoFactorSetupFlowProps> = ({
  twoFactorVerifyPath = routes.two_factor_verify.path,
  signInPath = routes.signin.path,
}) => {
  const [shouldBlockRender, setShouldBlockRender] = useState(false);
  const { navigate } = useNavigation();
  const passflow = usePassflow();
  const searchSource = useSearchSource();
  const leaveStep = useLeaveStep(signInPath);
  const goToSignIn = useCallback(() => leaveStep(signInSearch(searchSource.read()) || undefined), [leaveStep, searchSource]);
  // A page that opens on the setup has no earlier screen to load the app's look.
  useAppSettings();

  // Handle initial verification requirement check
  // User must be in partial auth state (have tfa_token) to access setup
  // On the hosted login page once per mount: the move is a page load, and a repeated effect must not start another.
  const left = useRef(false);
  useEffect(() => {
    if (!passflow.isTwoFactorVerificationRequired() && !(passflow.hostedSession && left.current)) {
      left.current = true;
      // Not in partial auth state - redirect to sign-in
      if (passflow.hostedSession) {
        // This exit cannot loop: the form shows whatever session is live. Nothing is counted in the browser's storage.
        goToSignIn();
      } else if (TwoFactorLoopPrevention.canRedirect()) {
        TwoFactorLoopPrevention.incrementRedirect();
        goToSignIn();
        setShouldBlockRender(true);
      } else {
        // Loop detected - let component handle gracefully
        setShouldBlockRender(false);
      }
    }
  }, [passflow, goToSignIn]);

  const handleSetupComplete = () => {
    // After setup is complete, redirect back to verify flow
    // User now has 2FA enabled and needs to verify with a code
    navigate({ to: twoFactorVerifyPath });
  };

  const handleCancel = () => {
    // User cancelled setup - reset loop prevention and go back to sign-in
    if (!passflow.hostedSession) TwoFactorLoopPrevention.reset();
    goToSignIn();
  };

  // Don't render if we're redirecting
  if (shouldBlockRender) {
    return null;
  }

  // Don't render if verification not required and no loop detected
  if (!passflow.isTwoFactorVerificationRequired() && (passflow.hostedSession || TwoFactorLoopPrevention.canRedirect())) {
    return null;
  }

  return <TwoFactorSetupForm onComplete={handleSetupComplete} onCancel={handleCancel} />;
};

export const TwoFactorSetupFlow = withHydration(TwoFactorSetupFlowScreen);
