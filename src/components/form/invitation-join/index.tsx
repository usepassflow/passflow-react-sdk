import { type InvitationToken, parseToken } from '@passflow/core';
import { type FC, useEffect } from 'react';
import { ErrorComponent } from '@/components/error';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { LoginScreen, type LoginScreenChrome, type LoginScreenState } from '@/components/ui';
import { routes, useSearchSource } from '@/context';
import { withError } from '@/hocs';
import { useAppSettings, useEmailCodeStep, useJoinInvite, useNavigation, usePassflow, useSignInEnding } from '@/hooks';
import { useHydrated } from '@/hooks/use-hydrated';
import { invitationLinkErrorMessage, undefinedOnCatch, useUrlParams } from '@/utils';

export type TInvitationJoinFlow = {
  successAuthRedirect?: string;
  signInPath?: string;
  signUpPath?: string;
};

const InvitationJoinFlow: FC<TInvitationJoinFlow> = ({
  signInPath = routes.signin.path,
  signUpPath = routes.signup.path,
  successAuthRedirect,
}) => {
  const { appSettings, currentStyles, loginAppTheme } = useAppSettings();
  const { navigate } = useNavigation();
  const searchSource = useSearchSource();
  const { get } = useUrlParams();
  const passflow = usePassflow();
  const hydrated = useHydrated();
  const { fetch: joinInvite, isLoading, error, isError } = useJoinInvite();
  const { ending, retry, finishSignIn } = useSignInEnding();
  // No resend: repeating the join is not a way to send another code.
  const emailCode = useEmailCodeStep();
  const invitationToken = get('invite_token');
  const invitationTokenData = invitationToken ? undefinedOnCatch(parseToken)(invitationToken) : undefined;
  const parsedTokenCache = passflow.getParsedTokens();
  const hasAuthenticatedSession = Boolean(parsedTokenCache?.access_token);

  useEffect(() => {
    if (invitationTokenData && !hasAuthenticatedSession) {
      navigate({ to: signInPath, search: searchSource.read() });
    }
  }, [hasAuthenticatedSession, invitationTokenData, navigate, searchSource, signInPath]);

  if (!invitationTokenData) {
    console.error('[passflow] invitation token could not be parsed');
    throw new Error(invitationLinkErrorMessage);
  }
  // Hydration renders what the signed-out server rendered.
  if (!hasAuthenticatedSession || !hydrated) return null;

  const {
    inviter_name: inviterName,
    tenant_name: tenantName,
    redirect_url: redirectUrl,
  } = invitationTokenData as InvitationToken;

  const acceptInvitation = async () => {
    if (!invitationToken) return;

    const answer = await joinInvite(invitationToken);
    if (!answer) return;
    // An account the server has not verified an address for gets an emailed code before the join completes.
    if (emailCode.enter(answer)) return;

    await finishSignIn(redirectUrl ?? successAuthRedirect, appSettings?.defaults?.redirect);
  };

  const verifyEmailCode = async (code: string) => {
    const answer = await emailCode.verify(code);
    if (answer) await finishSignIn(redirectUrl ?? successAuthRedirect, appSettings?.defaults?.redirect);
  };

  const navigateToSignIn = () => navigate({ to: signInPath, search: searchSource.read() });
  const navigateToSignUp = () => navigate({ to: signUpPath, search: searchSource.read() });

  if (ending !== 'none') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  const chrome: LoginScreenChrome = {
    title: `You've been invited to join ${tenantName}.`,
    subtitle: 'Review the invitation before continuing.',
    customCss: currentStyles?.custom_css,
    customLogo: currentStyles?.logo_url,
    customLogoAlt: `${loginAppTheme?.application_name ?? 'Application'} logo`,
    removeBranding: loginAppTheme?.remove_passflow_logo,
  };

  const { step } = emailCode;
  const backToInvitation = { label: 'Back to the invitation', onClick: emailCode.cancel };

  if (step.kind === 'code') {
    const state: LoginScreenState = {
      kind: 'email-code',
      message: step.message,
      error: emailCode.error,
      busy: emailCode.isVerifying,
      secondaryAction: backToInvitation,
      onSubmit: (code) => void verifyEmailCode(code),
    };
    return (
      <LoginScreen
        chrome={{ ...chrome, title: 'Verify your email', subtitle: 'Enter the code to finish signing in' }}
        state={state}
      />
    );
  }

  if (step.kind === 'link') {
    return (
      <LoginScreen
        chrome={{ ...chrome, title: 'Check your email', subtitle: undefined }}
        state={{ kind: 'status', tone: 'info', message: step.message, primaryAction: backToInvitation }}
      />
    );
  }

  return (
    <LoginScreen
      chrome={chrome}
      state={{
        kind: 'invitation',
        identity: parsedTokenCache?.id_token?.email,
        inviterName: inviterName || undefined,
        busy: isLoading,
        error: isError ? error : null,
        testId: 'invitation-join',
        acceptTestId: 'invitation-accept',
        onAccept: () => void acceptInvitation(),
        onSwitchAccount: navigateToSignIn,
        onCreateAccount: navigateToSignUp,
      }}
    />
  );
};

export const InvitationJoin = withError(InvitationJoinFlow, ErrorComponent);
