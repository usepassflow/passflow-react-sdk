/* eslint-disable complexity */
/* eslint-disable no-nested-ternary */
import type { FC } from 'react';
import * as Yup from 'yup';
import { withHydration } from '@/hocs/with-hydration';
import { VerifyChallengeApproval } from './verify-challenge-approval';
import { VerifyChallengeOTPManual } from './verify-challenge-otp-manual';
import { VerifyChallengeOTPRedirect } from './verify-challenge-otp-redirect';

import '@/styles/index.css';
import { failedFieldsOf, useUrlParams, verificationLinkErrorMessage } from '@/utils';
import { type RedirectUrlProps, redirectUrlOf } from '@/utils/redirect-url';

type TVerifyChallengeOTP = RedirectUrlProps & {
  /** How many digits the code has. Default 6. */
  numInputs?: number;
  /** Default true. */
  shouldAutoFocus?: boolean;
  signUpPath: string | null;
  /**
   * Where the edit button goes when no form of the flow opened this screen. Without it, `signUpPath`, or the default
   * sign-in path on a page that judges the hosted session.
   */
  signInPath?: string;
  twoFactorVerifyPath?: string;
};

const redirectSearchParamsVerifyChallengeOtpSchema = Yup.object().shape({
  appId: Yup.string().required(),
  challengeId: Yup.string().required(),
  otp: Yup.string().required(),
});

const searchParamsVerifyChallengeOtpSchema = Yup.object().shape({
  challengeId: Yup.string().required(),
  identity: Yup.string().oneOf(['email', 'phone']).required(),
  identityValue: Yup.string().required(),
  challengeType: Yup.string().required(),
  type: Yup.string().oneOf(['passwordless', 'passkey']).optional(),
});

const VerifyChallengeOTPScreen: FC<TVerifyChallengeOTP> = ({
  numInputs = 6,
  shouldAutoFocus = true,
  signUpPath,
  signInPath,
  twoFactorVerifyPath,
  ...names
}) => {
  const redirectUrl = redirectUrlOf(names);
  const { get } = useUrlParams({
    otp: '',
    app_id: '',
    challenge_id: '',
    identity: '',
    identity_value: '',
    challenge_type: '',
    type: '',
    flow: '',
  });

  // The approving device never completes the link itself, so nothing below applies to it.
  if (get('flow') === 'approval') {
    const challengeId = get('challenge_id');
    const otp = get('otp');
    // The key starts afresh for another request: its details and answers never mix with this one's.
    return <VerifyChallengeApproval key={`${challengeId} ${otp}`} challengeId={challengeId} otp={otp} />;
  }

  const typeChallenge = get('type');

  if (typeChallenge !== 'passwordless' && typeChallenge !== 'passkey') {
    const redirectParams = {
      appId: get('app_id'),
      challengeId: get('challenge_id'),
      otp: get('otp'),
    };

    try {
      redirectSearchParamsVerifyChallengeOtpSchema.validateSync(redirectParams, { abortEarly: false });
    } catch (error) {
      console.error('[passflow] invalid passwordless verification redirect', failedFieldsOf(error));
      throw new Error(verificationLinkErrorMessage);
    }

    const { appId, otp, challengeId } = redirectParams;

    return (
      <VerifyChallengeOTPRedirect appId={appId} challengeId={challengeId} otp={otp} twoFactorVerifyPath={twoFactorVerifyPath} />
    );
  }

  const params = {
    challengeId: get('challenge_id'),
    identity: get('email') ? 'email' : get('phone') ? 'phone' : null,
    identityValue: get('email') ? get('email') : get('phone') ? get('phone') : null,
    challengeType: get('challenge_type'),
    type: get('type'),
  };

  try {
    searchParamsVerifyChallengeOtpSchema.validateSync(params, { abortEarly: false });
  } catch (error) {
    console.error('[passflow] invalid passwordless verification link', failedFieldsOf(error));
    throw new Error(verificationLinkErrorMessage);
  }

  const { challengeId, identity, identityValue, challengeType, type } = params;

  if (!type) {
    console.error('[passflow] passwordless verification link is missing its flow type');
    throw new Error(verificationLinkErrorMessage);
  }

  return (
    <VerifyChallengeOTPManual
      identity={identity}
      identityValue={identityValue}
      challengeType={challengeType}
      challengeId={challengeId}
      type={type as 'passwordless' | 'passkey'}
      numInputs={numInputs}
      shouldAutoFocus={shouldAutoFocus}
      signUpPath={signUpPath}
      signInPath={signInPath}
      redirectUrl={redirectUrl}
      twoFactorVerifyPath={twoFactorVerifyPath}
    />
  );
};

export const VerifyChallengeOTP = withHydration(VerifyChallengeOTPScreen);
