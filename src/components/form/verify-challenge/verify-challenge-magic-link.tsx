/* eslint-disable no-nested-ternary */
import type { PassflowPasswordlessResponse, PassflowPasswordlessSignInPayload } from '@passflow/core';
import { type FC, useEffect, useMemo, useRef, useState } from 'react';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { AntiBotCheck, Button, LoginScreen } from '@/components/ui';
import { routes, useSearchSource } from '@/context';
import { withHydration } from '@/hocs/with-hydration';
import { useAntiBot, useAppSettings, usePassflow, useSignIn, useSignInEnding } from '@/hooks';
import { useLeaveStep } from '@/hooks/use-leave-step';
import { useReloadWhenRequestIsOver } from '@/hooks/use-reload-when-request-is-over';
import { useSecondFactorRoute } from '@/hooks/use-second-factor-route';
import { Wrapper } from '../wrapper';
import '@/styles/index.css';
import {
  invitationErrorMessageFrom,
  passwordlessLinkExpiredMessage,
  passwordlessSignInFailedMessage,
  passwordlessWaitCompletedMessage,
  passwordlessWaitDeniedMessage,
  setupErrorMessageFrom,
  signInSearch,
  useUrlParams,
} from '@/utils';

const challengeTypeFullString = {
  email: 'email address',
  phone: 'phone number',
};

const WAIT_FAILURE_MESSAGES = {
  denied: passwordlessWaitDeniedMessage,
  expired: passwordlessLinkExpiredMessage,
  completed: passwordlessWaitCompletedMessage,
};

const useResendPayload = () => {
  const { createTenantForNewUser } = useAppSettings();
  const { get } = useUrlParams({
    identity: '',
    identity_value: '',
    challenge_type: '',
    type: '',
    redirect_url: '',
  });

  const identity = get('email') ? 'email' : get('phone') ? 'phone' : undefined;
  const identityValue = get('email') ? get('email') : get('phone') ? get('phone') : undefined;
  const redirectUrl = get('redirect_url');
  const inviteToken = get('invite_token');

  return {
    identity,
    identityValue,
    redirectUrl,
    type: get('type') as 'passkey' | 'password' | 'passwordless',
    resendPayload: {
      ...(identity === 'email' ? { email: identityValue } : undefined),
      ...(identity === 'phone' ? { phone: identityValue } : undefined),
      challenge_type: get('challenge_type'),
      create_tenant: createTenantForNewUser,
      redirect_url: redirectUrl,
      ...(inviteToken ? { invite_token: inviteToken } : {}),
    } as PassflowPasswordlessSignInPayload,
  };
};

/** A link was sent and this tab has nothing to wait for: the user follows it. */
const MagicLinkSent: FC = () => {
  const { appSettings, currentStyles, loginAppTheme } = useAppSettings();
  const { fetch: refetch } = useSignIn();
  // The resend is a passwordless start, which the server can ask a human check for.
  const antiBot = useAntiBot(appSettings);
  const { identity, identityValue, type, resendPayload } = useResendPayload();

  const onClickResendHandler = async () => {
    await refetch(resendPayload, type);
  };

  return (
    <Wrapper
      title='Check your email'
      className='passflow-verify-challenge-magic-link-wrapper'
      customCss={currentStyles?.custom_css}
      customLogo={currentStyles?.logo_url}
      removeBranding={loginAppTheme?.remove_passflow_logo}
    >
      <div className='passflow-verify-challenge-magic-link-container'>
        <p className='passflow-verify-challenge-magic-link-text'>
          We sent a link to {challengeTypeFullString[identity as keyof typeof challengeTypeFullString]}{' '}
          {identityValue && <strong className='passflow-verify-challenge-magic-link-text--strong'>{identityValue}</strong>}.
          Open the link to continue.
        </p>
        {type === 'passwordless' && (
          <Button
            size='big'
            variant='secondary'
            type='button'
            className='passflow-button-resend-magic-link'
            // eslint-disable-next-line @typescript-eslint/no-misused-promises
            onClick={onClickResendHandler}
          >
            Resend email
          </Button>
        )}
        {antiBot ? <AntiBotCheck {...antiBot} /> : null}
      </div>
    </Wrapper>
  );
};

type MagicLinkWaitingProps = {
  challengeId: string;
  signInPath: string;
  onResent: (answer: PassflowPasswordlessResponse) => void;
};

/** This tab started the sign-in and holds its secret: it takes the session once the link is approved on any device. */
const MagicLinkWaiting: FC<MagicLinkWaitingProps> = ({ challengeId, signInPath, onResent }) => {
  const passflow = usePassflow();
  const { appSettings, currentStyles, loginAppTheme } = useAppSettings();
  // The wait below starts once, and settings can arrive after it.
  const appDefault = useRef<string | undefined>(undefined);
  appDefault.current = appSettings?.defaults?.redirect;
  const leaveStep = useLeaveStep(signInPath);
  const routeToSecondFactor = useSecondFactorRoute();
  const { fetch: refetch, isLoading: isResending, isError: isResendError, error: resendError } = useSignIn();
  const searchSource = useSearchSource();
  const { redirectUrl, type, resendPayload } = useResendPayload();
  const { ending, retry, finishSignIn } = useSignInEnding();
  const [failure, setFailure] = useState<string | null>(null);
  // The resend is a passwordless start, which the server can ask a human check for.
  const antiBot = useAntiBot(appSettings);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const wait = async () => {
      try {
        const result = await passflow.waitForPasswordlessSignIn(challengeId, { signal });
        if (signal.aborted) return;

        if (result.status === 'signed-in') {
          await finishSignIn(redirectUrl, appDefault.current);
        } else if (result.status === 'second-factor-required') {
          if (!routeToSecondFactor()) setFailure(passwordlessSignInFailedMessage);
        } else {
          setFailure(WAIT_FAILURE_MESSAGES[result.status]);
        }
      } catch (error) {
        if (signal.aborted) return;
        console.error('[passflow] waiting for the passwordless sign-in failed', error);
        setFailure(setupErrorMessageFrom(error) ?? invitationErrorMessageFrom(error) ?? passwordlessSignInFailedMessage);
      }
    };
    void wait();

    return () => controller.abort();
  }, [passflow, challengeId]);

  const backToSignIn = () => leaveStep(signInSearch(searchSource.read()));
  const reloadWhenRequestIsOver = useReloadWhenRequestIsOver();
  const isRequestRefused = isResendError && resendError?.startAgain === true;
  // The sign-in page first: reloaded here, "Start again" would lead back to this wait and its old link.
  useEffect(() => {
    if (isRequestRefused) void reloadWhenRequestIsOver(backToSignIn);
  }, [isRequestRefused]);

  const resend = async () => {
    const answer = await refetch(resendPayload, 'passwordless');
    if (answer) onResent(answer as PassflowPasswordlessResponse);
  };

  if (ending !== 'none') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  const chrome = {
    customCss: currentStyles?.custom_css,
    customLogo: currentStyles?.logo_url,
    customLogoAlt: `${loginAppTheme?.application_name ?? 'Application'} logo`,
    removeBranding: loginAppTheme?.remove_passflow_logo,
  };

  if (failure) {
    return (
      <LoginScreen
        chrome={{ ...chrome, title: 'Sign-in not completed' }}
        state={{
          kind: 'status',
          tone: 'error',
          message: failure,
          testId: 'passwordless-wait-failure',
          primaryAction: {
            label: 'Start again',
            onClick: () => {
              backToSignIn();
              void reloadWhenRequestIsOver();
            },
          },
        }}
      />
    );
  }

  return (
    <LoginScreen
      chrome={{ ...chrome, title: 'Check your email' }}
      state={{
        kind: 'passwordless-waiting',
        error: isResendError ? resendError?.message : null,
        resend:
          type === 'passwordless' ? { restartKey: challengeId, busy: isResending, onResend: () => void resend() } : undefined,
        testId: 'passwordless-waiting',
      }}
      antiBot={antiBot}
    />
  );
};

type VerifyChallengeMagicLinkProps = {
  signInPath?: string;
};

const VerifyChallengeMagicLinkScreen: FC<VerifyChallengeMagicLinkProps> = ({ signInPath = routes.signin.path }) => {
  const passflow = usePassflow();
  const { get, set } = useUrlParams();
  // The address bar does not re-render on a write, so a resend asks for it.
  const [, setResendCount] = useState(0);
  const challengeId = get('challenge_id');

  // A pending record is how this screen knows this tab started the sign-in.
  // Read once per challenge: core drops the record when the wait ends, and the outcome must stay on this screen.
  const pending = useMemo(() => (challengeId ? passflow.getPendingPasswordlessSignIn(challengeId) : undefined), [challengeId]);

  if (!challengeId || !pending) return <MagicLinkSent />;

  return (
    <MagicLinkWaiting
      challengeId={challengeId}
      signInPath={signInPath}
      onResent={(answer) => {
        set({ challenge_id: answer.challenge_id, expires_at: String(answer.expires_at) });
        setResendCount((count) => count + 1);
      }}
    />
  );
};

export const VerifyChallengeMagicLink = withHydration(VerifyChallengeMagicLinkScreen);
