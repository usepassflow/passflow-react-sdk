import type {
  InternalStrategyChallenge,
  PassflowPasswordlessResponse,
  PassflowPasswordlessSignInCompletePayload,
  PassflowPasswordlessSignInPayload,
} from '@passflow/core';
/* eslint-disable no-void */
/* eslint-disable complexity */
import { type FC, useContext, useEffect, useId, useState } from 'react';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { followParentAnswer } from '@/components/provider/passflow-provider';
import { AntiBotCheck, Button, FieldOtp, Icon } from '@/components/ui';
import { PassflowContext, routes, useSearchSource } from '@/context';
import { useAntiBot, useAppSettings, useNavigation, usePasswordlessComplete, useSignIn, useSignInEnding } from '@/hooks';
import { useLeaveStep } from '@/hooks/use-leave-step';
import { useSecondFactorRoute } from '@/hooks/use-second-factor-route';
import { authRedirectErrorMessage, signInSearch, useUrlParams } from '@/utils';
import { Wrapper } from '../wrapper';
import { TimerButton } from './timer-button';

import '@/styles/index.css';

type VerifyChallengeOTPManualProps = {
  identity: string | null;
  identityValue: string | null;
  challengeType: string | null;
  challengeId: string | null;
  type: 'passwordless' | 'passkey' | null;
  numInputs: number;
  shouldAutoFocus: boolean;
  signUpPath: string;
  signInPath?: string;
  successAuthRedirect?: string;
  twoFactorVerifyPath?: string;
};

const challengeTypeFullString = {
  email: 'email address',
  phone: 'phone number',
};

export const VerifyChallengeOTPManual: FC<VerifyChallengeOTPManualProps> = ({
  identity,
  identityValue,
  challengeType,
  challengeId,
  type,
  numInputs,
  shouldAutoFocus,
  successAuthRedirect,
  signUpPath,
  signInPath,
  twoFactorVerifyPath,
}) => {
  const routeToSecondFactor = useSecondFactorRoute(twoFactorVerifyPath);
  const { appSettings, createTenantForNewUser, currentStyles, loginAppTheme } = useAppSettings();
  // The resend is a passwordless start, which the server can ask a human check for.
  const antiBot = useAntiBot(appSettings);
  const { navigate } = useNavigation();
  const { fetch: refetch } = useSignIn();
  const { fetch: fetchPasswordlessComplete, isError, error } = usePasswordlessComplete();
  const [valueOTP, setValueOTP] = useState('');
  const [paramsError, setParamsError] = useState<string | null>(null);
  const { ending, retry, finishSignIn } = useSignInEnding();
  const { get, set } = useUrlParams();
  const searchSource = useSearchSource();
  const otpId = useId();
  const context = useContext(PassflowContext);
  const leaveStep = useLeaveStep(signInPath ?? routes.signin.path);
  const otpErrorId = `${otpId}-error`;

  const onChangeOTP = (value: string) => setValueOTP(value);

  const onClickResendHandler = async () => {
    if (type && identity && identityValue && challengeType) {
      const inviteToken = get('invite_token');
      const payload: PassflowPasswordlessSignInPayload = {
        create_tenant: createTenantForNewUser,
        challenge_type: challengeType as InternalStrategyChallenge,
        redirect_url: successAuthRedirect ?? '',
        ...(identity === 'email' ? { email: identityValue } : { phone: identityValue }),
        ...(inviteToken ? { invite_token: inviteToken } : {}),
      };

      const refetchResponse = (await refetch(payload, type)) as PassflowPasswordlessResponse;
      if (refetchResponse) {
        // Not a new history entry: Back must still lead to the form that asked for the code.
        set({ challenge_id: refetchResponse.challenge_id }, { replace: true });
      } else {
        setParamsError('Something went wrong. Please try again later.');
      }
    }
  };

  useEffect(() => {
    if (valueOTP.length === numInputs && challengeId) {
      const payload: PassflowPasswordlessSignInCompletePayload = {
        challenge_id: challengeId,
        challenge_type: 'otp',
        otp: valueOTP,
      };
      const fetchData = async () => {
        const response = await fetchPasswordlessComplete(payload);
        if (response) {
          // The code completed the first factor only: no tokens yet.
          if (routeToSecondFactor()) return;
          const parentAnswer = followParentAnswer(response, context?.state.appId);
          if (parentAnswer === 'refused') setParamsError(authRedirectErrorMessage);
          if (parentAnswer !== 'none') return;
          await finishSignIn(response.redirect_url);
        }
      };
      void fetchData();
    }
  }, [valueOTP, numInputs, fetchPasswordlessComplete, challengeId]);

  if (paramsError) throw new Error(paramsError);

  if (ending !== 'none') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  // Sign-in and sign-up both lead here. A code screen opened directly has no form behind it.
  const onClickNavigateBack = () => {
    if (context?.hosted?.pageSession) {
      leaveStep();
      return;
    }
    const search = new URLSearchParams(signInSearch(searchSource.read()));
    // The form copies its search to the next code screen, which would show this email over a new phone number.
    for (const key of ['email', 'phone', 'type', 'challenge_type', 'create_tenant']) search.delete(key);
    navigate({ to: signInPath ?? signUpPath, search: search.toString(), backToForm: true });
  };

  return (
    <Wrapper
      title={`Verify your ${identity}`}
      subtitle={`We sent a code to your ${challengeTypeFullString[identity as keyof typeof challengeTypeFullString]}`}
      className='passflow-verify-otp'
      customCss={currentStyles?.custom_css}
      customLogo={currentStyles?.logo_url}
      removeBranding={loginAppTheme?.remove_passflow_logo}
    >
      <div className='passflow-verify-otp-container'>
        {identityValue && (
          <Button
            size='big'
            type='button'
            variant='outlined'
            className='passflow-verify-otp-button'
            withIcon
            onClick={onClickNavigateBack}
          >
            <Icon id={identity === 'email' ? 'mail' : 'phone'} type='general' size='small' />
            {identityValue}
            <Icon id='edit' type='general' size='small' className='passflow-verify-otp-button-icon' />
          </Button>
        )}
        <div id='otp-wrapper' className='passflow-verify-otp-wrapper'>
          <FieldOtp
            id={otpId}
            name='otp'
            length={numInputs}
            value={valueOTP}
            onChange={onChangeOTP}
            state={isError ? 'error' : 'default'}
            label='Verification code'
            describedBy={isError ? otpErrorId : undefined}
            autoFocus={shouldAutoFocus}
          />
          {isError && (
            <div className='passflow-verify-otp-error'>
              <Icon size='small' id='warning' type='general' className='icon-warning' />
              <span id={otpErrorId} className='passflow-verify-otp-error-text'>
                {error}
              </span>
            </div>
          )}
        </div>
      </div>
      {type === 'passwordless' && (
        <p className='passflow-verify-otp-resend'>
          Didn&apos;t receive a code?
          <TimerButton totalSecond={30} onClick={() => void onClickResendHandler()} />
        </p>
      )}
      {antiBot ? <AntiBotCheck {...antiBot} /> : null}
    </Wrapper>
  );
};
