import type {
  InternalStrategyChallenge,
  PassflowPasswordlessResponse,
  PassflowPasswordlessSignInPayload,
} from '@passflow/core';
/* eslint-disable no-void */
/* eslint-disable complexity */
import { type FC, useContext, useRef, useState } from 'react';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { followParentAnswer } from '@/components/provider/passflow-provider';
import { AntiBotCheck } from '@/components/ui';
import { LoginSentCodeCard } from '@/components/ui/login-screen/sent-code-card';
import { PassflowContext, routes, useSearchSource } from '@/context';
import { useAntiBot, useAppSettings, useNavigation, usePasswordlessComplete, useSignIn, useSignInEnding } from '@/hooks';
import { useLeaveStep } from '@/hooks/use-leave-step';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { useSecondFactorRoute } from '@/hooks/use-second-factor-route';
import { authRedirectErrorMessage, freshSignInSearch, useUrlParams } from '@/utils';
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
  signUpPath: string | null;
  signInPath?: string;
  redirectUrl?: string;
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
  redirectUrl,
  signUpPath,
  signInPath,
  twoFactorVerifyPath,
}) => {
  const routeToSecondFactor = useSecondFactorRoute(twoFactorVerifyPath);
  const { appSettings, createTenantForNewUser } = useAppSettings();
  const chrome = useLoginChrome();
  // The resend is a passwordless start, which the server can ask a human check for.
  const antiBot = useAntiBot(appSettings);
  const { navigate } = useNavigation();
  const { fetch: refetch } = useSignIn();
  const { fetch: fetchPasswordlessComplete, error, readError, reset } = usePasswordlessComplete();
  const [valueOTP, setValueOTP] = useState('');
  const codeRef = useRef<HTMLInputElement>(null);
  const [paramsError, setParamsError] = useState<string | null>(null);
  const { ending, retry, finishSignIn } = useSignInEnding();
  const { get, set } = useUrlParams();
  const searchSource = useSearchSource();
  const context = useContext(PassflowContext);
  const leaveStep = useLeaveStep(signInPath ?? routes.signin.path);

  const submit = async (id: string, otp: string) => {
    const response = await fetchPasswordlessComplete({ challenge_id: id, challenge_type: 'otp', otp });
    if (response) {
      // The code completed the first factor only: no tokens yet.
      if (routeToSecondFactor()) return;
      const parentAnswer = followParentAnswer(response, context?.state.appId);
      if (parentAnswer === 'refused') setParamsError(authRedirectErrorMessage);
      if (parentAnswer !== 'none') return;
      await finishSignIn(response.redirect_url);
    } else if (readError()) {
      // Typing over a full code would send it again. A late refusal of an older check has no error and clears nothing.
      setValueOTP('');
    }
  };

  const onChangeOTP = (value: string) => {
    // On iOS a paste reports the value even when it did not change: the same code must not be sent twice.
    if (value === valueOTP) return;
    reset();
    setValueOTP(value);
    if (value.length === numInputs && challengeId) void submit(challengeId, value);
  };

  const onClickResendHandler = async () => {
    if (type && identity && identityValue && challengeType) {
      reset();
      setValueOTP('');
      codeRef.current?.focus();
      const inviteToken = get('invite_token');
      const payload: PassflowPasswordlessSignInPayload = {
        create_tenant: createTenantForNewUser,
        challenge_type: challengeType as InternalStrategyChallenge,
        redirect_url: redirectUrl ?? '',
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

  if (paramsError) throw new Error(paramsError);

  if (ending !== 'none') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  // Sign-in and sign-up both lead here. A code screen opened directly has no form behind it.
  const onClickNavigateBack = () =>
    context?.hosted?.pageSession
      ? leaveStep()
      : navigate({
          to: signInPath ?? signUpPath ?? routes.signin.path,
          search: freshSignInSearch(searchSource.read()) || undefined,
          backToForm: true,
        });

  return (
    <Wrapper
      title={`Verify your ${identity}`}
      subtitle={`We sent a code to your ${challengeTypeFullString[identity as keyof typeof challengeTypeFullString]}`}
      className='passflow-verify-otp'
      {...chrome}
    >
      <LoginSentCodeCard
        ref={codeRef}
        address={
          identityValue
            ? { kind: identity === 'email' ? 'email' : 'phone', value: identityValue, onEdit: onClickNavigateBack }
            : undefined
        }
        length={numInputs}
        code={valueOTP}
        error={error}
        autoFocus={shouldAutoFocus}
        onCodeChange={onChangeOTP}
      />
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
