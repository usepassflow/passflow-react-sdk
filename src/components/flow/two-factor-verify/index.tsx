import type { TwoFactorChallengeResponse } from '@passflow/core';
import type { FC } from 'react';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { SignInEndingScreen } from '@/components/form/signed-in';
import {
  TwoFactorPasskeyForm,
  TwoFactorPushForm,
  TwoFactorRecoveryForm,
  TwoFactorSentCodeForm,
  TwoFactorVerifyForm,
} from '@/components/form/two-factor-verify';
import { hasFollowedOIDCRedirect } from '@/components/provider/passflow-provider';
import { LoginScreen } from '@/components/ui';
import { PassflowContext, routes, useSearchSource } from '@/context';
import { withHydration } from '@/hocs/with-hydration';
import { type TwoFactorSignInMethod, usePassflow, useSignInEnding } from '@/hooks';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useLeaveStep } from '@/hooks/use-leave-step';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { isSignInMethod, useTwoFactorChallenge } from '@/hooks/use-two-factor-challenge';
import { useTwoFactorEnrollment } from '@/hooks/use-two-factor-enrollment';
import {
  endsTwoFactorSignIn,
  getUserFriendlyErrorMessage,
  signInSearch,
  twoFactorRateLimitedMessage,
  twoFactorSwitchLimitedMessage,
  twoFactorTryAgainMessage,
} from '@/utils';
import { type RedirectUrlProps, redirectUrlOf } from '@/utils/redirect-url';
import { getTwoFactorChallengeScreenProps, getTwoFactorEnrollmentScreenProps, type TwoFactorChallengeStep } from './screen';

import '@/styles/index.css';

export type TwoFactorVerifyFlowProps = RedirectUrlProps & {
  signInPath?: string;
  /** The relying party a passkey second factor is checked against: the one the first factor's passkey uses. */
  relyingPartyId?: string;
};

const TwoFactorVerifyFlowScreen: FC<TwoFactorVerifyFlowProps> = ({
  signInPath = routes.signin.path,
  relyingPartyId,
  ...names
}) => {
  const redirectUrl = redirectUrlOf(names);
  const [step, setStep] = useState<TwoFactorChallengeStep>({ kind: 'challenging' });
  const passflow = usePassflow();
  // A page that opens on the second factor has no earlier screen to load the app's look.
  useAppSettings();
  const appChrome = useLoginChrome();
  const { ending, retry, finishSignIn } = useSignInEnding();
  const searchSource = useSearchSource();
  const leaveStep = useLeaveStep(signInPath);
  const hosted = useContext(PassflowContext)?.hosted;
  // Read once: a screen must not blank when core's 5 minute pending state expires under it.
  const [pendingOnLanding, setPendingOnLanding] = useState(() => passflow.isTwoFactorVerificationRequired());

  const goToSignIn = useCallback(() => leaveStep(signInSearch(searchSource.read())), [leaveStep, searchSource]);

  const continueSignIn = async () => {
    // `/auth/2fa/*` is an interceptor-matched endpoint, so an OIDC login that
    // required a second factor has already been dispatched back to the RP by
    // the time this runs. Navigating again would cancel that in flight — see
    // `hasFollowedOIDCRedirect`.
    if (hasFollowedOIDCRedirect()) return;

    // A landing that owed this factor is over: settings that waited for it can apply.
    hosted?.clearLanding();
    try {
      // With nowhere to go the user stays: the screen is already the finished one, which says they are signed in.
      // With a hosted session the app's default is not used, and a failed read must not stop the end of the sign-in.
      await finishSignIn(
        redirectUrl,
        redirectUrl || passflow.hostedSession ? undefined : (await passflow.getAppSettings()).defaults?.redirect,
      );
    } catch {
      // No target to go to: as above.
    }
  };

  const enrollment = useTwoFactorEnrollment({ onFinished: () => void continueSignIn() });
  const twoFactor = useTwoFactorChallenge({ relyingPartyId });
  const { challenge, offeredMethods } = twoFactor;

  // This cannot loop: the sign-in screen sends the user back here only with a pending sign-in. On the hosted login page
  // once per mount: the move is a page load, and a repeated effect must not start another. Any other flow may register
  // its own router after the first run, so there the repeat makes the move.
  const left = useRef(false);
  useEffect(() => {
    if (pendingOnLanding || (passflow.hostedSession && left.current)) return;
    // The provider takes a `#tfa_token=` in this page's address after the first render.
    if (passflow.isTwoFactorVerificationRequired()) {
      setPendingOnLanding(true);
      return;
    }
    left.current = true;
    goToSignIn();
  }, [passflow, pendingOnLanding, goToSignIn]);

  // The held challenge is a refused first code's: no code is pending under it, so it cannot be answered or gone back to.
  const [noCodePending, setNoCodePending] = useState(false);

  const openChallenge = ({ method }: TwoFactorChallengeResponse) => {
    setNoCodePending(false);
    setStep(isSignInMethod(method) ? { kind: 'answer' } : { kind: 'choosing' });
  };

  const requestChallenge = async () => {
    setStep({ kind: 'challenging' });
    const result = await twoFactor.requestChallenge();
    if (result.ok) {
      openChallenge(result.challenge);
      return;
    }
    const { type, challenge: refused } = result.error;
    if (type === 'sms_quota' || type === 'send_limited' || type === 'send_refused') {
      // No code went out. The user's other methods still work: from the refusal when it names them, else a recovery code.
      const message = getUserFriendlyErrorMessage(result.error);
      const usable = refused?.suggested_method && refused.alternative_methods?.some(isSignInMethod);
      if (usable && refused?.suggested_method) {
        setNoCodePending(true);
        setStep({ kind: 'choosing', error: message, refused: refused.suggested_method });
      } else setStep({ kind: 'refused', message, canRetry: type === 'send_limited' });
    } else if (endsTwoFactorSignIn(type)) enrollment.end(type, getUserFriendlyErrorMessage(result.error));
    else setStep({ kind: type === 'not_enabled' ? 'not_enabled' : 'failed' });
  };

  const verifying = pendingOnLanding && enrollment.screen.kind === 'verify';

  // Once per mount: every request spends budget, so a repeated effect must not send another.
  const requested = useRef(false);
  useEffect(() => {
    if (!verifying || requested.current) return;
    requested.current = true;
    void requestChallenge();
  }, [verifying]);

  if (!pendingOnLanding) return null;

  // The finished screen already says the user is signed in; only a target that could not be used needs its own.
  if (ending !== 'none' && ending !== 'signed-in') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  const { screen } = enrollment;
  const invitationRefused = screen.kind === 'ended' && screen.invitationRefused;
  const enrollmentProps = getTwoFactorEnrollmentScreenProps(
    enrollment,
    invitationRefused ? () => leaveStep(signInSearch(searchSource.read()), { dropInvitation: true }) : goToSignIn,
  );
  if (enrollmentProps) return <LoginScreen {...enrollmentProps} chrome={{ ...appChrome, ...enrollmentProps.chrome }} />;

  const canAnswer = challenge !== null && !noCodePending && isSignInMethod(challenge.method);

  const switchTo = async (method: TwoFactorSignInMethod) => {
    setStep({ kind: 'choosing', busyId: method });
    const result = await twoFactor.switchMethod(method);
    if (result.ok) {
      openChallenge(result.challenge);
      return;
    }
    // The failure is shown here; the current method's form must not take it for its own.
    twoFactor.clearError();
    const { type } = result.error;
    if (type === 'expired' || type === 'invitation_refused') {
      enrollment.end(type, getUserFriendlyErrorMessage(result.error));
    } else if (type === 'send_limited' && canAnswer && challenge.method !== method) {
      // Nothing new was sent, and the current challenge still works.
      setStep({ kind: 'answer', notice: getUserFriendlyErrorMessage(result.error) });
    } else if (type === 'sms_quota' || type === 'send_limited' || type === 'send_refused') {
      // No code went out for this method; the list keeps the others.
      setStep({ kind: 'choosing', error: getUserFriendlyErrorMessage(result.error), refused: method });
    } else if (type === 'rate_limited' && canAnswer) {
      // Verify has its own limit, and the current challenge still works.
      setStep({ kind: 'answer', notice: twoFactorSwitchLimitedMessage });
    } else {
      setStep({
        kind: 'choosing',
        error: type === 'rate_limited' ? twoFactorRateLimitedMessage : twoFactorTryAgainMessage,
      });
    }
  };

  const chooseAnotherWay = () => {
    twoFactor.clearError();
    setStep({ kind: 'choosing' });
  };

  const refusedMethod = step.kind === 'choosing' ? step.refused : undefined;
  const canGoBack = canAnswer && challenge.method !== refusedMethod;
  const challengeProps = getTwoFactorChallengeScreenProps(step, {
    offeredMethods: offeredMethods.filter((method) => method !== refusedMethod),
    onRetry: () => void requestChallenge(),
    onUseRecoveryCode: () => setStep({ kind: 'recovery' }),
    onSelect: (method) => void switchTo(method),
    onBack: canGoBack ? () => setStep({ kind: 'answer' }) : undefined,
    onBackToSignIn: goToSignIn,
  });
  if (challengeProps) return <LoginScreen {...challengeProps} chrome={{ ...appChrome, ...challengeProps.chrome }} />;

  const enrolled = screen.kind === 'verify' ? screen : undefined;
  const formProps = {
    notice: step.kind === 'answer' ? step.notice : undefined,
    deviceTrustAvailable: challenge?.device_trust_available ?? enrolled?.deviceTrustAvailable,
    accountHint: challenge?.account_hint ?? enrolled?.accountHint,
    onSuccess: enrollment.complete,
    onUseAnotherWay: offeredMethods.length > 0 ? chooseAnotherWay : undefined,
    onEnded: enrollment.end,
    onBackToSignIn: goToSignIn,
  };

  if (step.kind === 'recovery') return <TwoFactorRecoveryForm {...formProps} onUseAnotherWay={undefined} shouldAutoFocus />;

  switch (challenge?.method) {
    case 'passkey':
      return <TwoFactorPasskeyForm {...formProps} challenge={twoFactor} />;
    case 'push_webpush':
      return <TwoFactorPushForm {...formProps} challenge={twoFactor} />;
    case 'email_otp':
    case 'sms_otp':
      return <TwoFactorSentCodeForm {...formProps} challenge={twoFactor} />;
    case 'recovery_codes':
      return <TwoFactorRecoveryForm {...formProps} shouldAutoFocus />;
    default:
      return (
        <TwoFactorVerifyForm
          {...formProps}
          subtitle={enrolled?.notice}
          numInputs={challenge?.totp_digits ?? enrolled?.digits}
        />
      );
  }
};

export const TwoFactorVerifyFlow = withHydration(TwoFactorVerifyFlowScreen);
