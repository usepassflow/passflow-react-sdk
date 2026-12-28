import { type InvitationToken, parseToken, TokenDeliveryMode } from '@passflow/core';
import { type FC, useContext, useEffect, useRef, useState } from 'react';
import { ErrorComponent } from '@/components/error';
import { SessionErrorScreen, SessionLoadingScreen } from '@/components/form/hosted-session';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { LoginScreen, type LoginScreenChrome, type LoginScreenState } from '@/components/ui';
import { NavigationContext, PassflowContext, routes, useSearchSource } from '@/context';
import { withError } from '@/hocs';
import { useAppSettings, useAuth, useEmailCodeStep, useJoinInvite, useNavigation, usePassflow, useSignInEnding } from '@/hooks';
import { useHydrated } from '@/hooks/use-hydrated';
import { useLeaveStep } from '@/hooks/use-leave-step';
import {
  invitationLinkErrorMessage,
  joinedTenantOf,
  undefinedOnCatch,
  useUrlParams,
  withoutRedirectErrors,
  withPromptLogin,
} from '@/utils';
import { isText } from '@/utils/is-text';
import { logoAlt } from '@/utils/logo-alt';
import { type RedirectUrlProps, redirectUrlOf } from '@/utils/redirect-url';
import { accountOfIdToken, checkPerson, personChangedMessage, personSwitchedMessage } from '@/utils/same-person';

export type TInvitationJoinFlow = RedirectUrlProps & {
  signInPath?: string;
  /** Null: no link to it. */
  signUpPath?: string | null;
};

const InvitationJoinFlow: FC<TInvitationJoinFlow> = ({
  signInPath = routes.signin.path,
  signUpPath = routes.signup.path,
  ...names
}) => {
  const redirectUrl = redirectUrlOf(names);
  const { appSettings, currentStyles, loginAppTheme } = useAppSettings();
  const { navigate } = useNavigation();
  const { gate } = useContext(NavigationContext);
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
  const leaveStep = useLeaveStep(signInPath);

  // On a page that judges the hosted session: the person this screen was shown to. The screen then stays, whatever the
  // session does, and the join acts for that person only. Accept shows it to the new person when the session changed.
  const judgesSession = useContext(PassflowContext)?.hosted?.pageSession !== undefined;
  const { isSessionLoading, sessionError, retrySession } = useAuth();
  const [personCheck, setPersonCheck] = useState<'none' | 'checking' | 'changed' | 'switched'>('none');
  const shownTo = useRef<string | undefined>(undefined);
  const session = passflow.hostedSession?.state;
  if (judgesSession && session?.status === 'signed-in') shownTo.current ??= session.session.sub;
  // Only the person the join acts for is named.
  const sentAccount: unknown =
    session?.status === 'signed-in' && session.session.sub === shownTo.current ? session.session.account : undefined;
  const account = isText(sentAccount) ? sentAccount : undefined;

  // A cookie app has no access token in the page.
  const isSignedIn =
    gate || passflow.getDeliveryMode() === TokenDeliveryMode.Cookie
      ? passflow.isAuthenticated()
      : Boolean(parsedTokenCache?.access_token);
  const hasAuthenticatedSession = judgesSession ? shownTo.current !== undefined : isSignedIn;
  const isSessionUnknown = isSessionLoading || sessionError !== undefined;

  useEffect(() => {
    if (invitationTokenData && !hasAuthenticatedSession && !isSessionUnknown) {
      // The form by name: the session this page was loaded with may have ended, and would lead back here.
      const search = withoutRedirectErrors(searchSource.read());
      navigate({ to: signInPath, search: judgesSession ? withPromptLogin(search) : search, ...(gate && { replace: true }) });
    }
  }, [hasAuthenticatedSession, isSessionUnknown, invitationTokenData, judgesSession, navigate, searchSource, signInPath, gate]);

  if (!invitationTokenData) {
    console.error('[passflow] invitation token could not be parsed');
    throw new Error(invitationLinkErrorMessage);
  }
  if (!hasAuthenticatedSession && sessionError)
    return <SessionErrorScreen error={sessionError} onRetry={retrySession} onSignInAgain={() => leaveStep()} />;
  if (!hasAuthenticatedSession && isSessionLoading) return <SessionLoadingScreen />;
  // Hydration renders what the signed-out server rendered.
  if (!hasAuthenticatedSession || !hydrated) return null;

  const {
    inviter_name: inviterName,
    tenant_name: tenantName,
    redirect_url: invitationAddress,
  } = invitationTokenData as InvitationToken;

  // With a hosted session only the invitation the server accepted names an address, and the join has no other.
  const finishJoin = (answer: unknown) =>
    passflow.hostedSession
      ? finishSignIn(invitationAddress, undefined, {
          issued: true,
          joined: judgesSession,
          joinedTenantId: joinedTenantOf(invitationToken ?? undefined, answer),
        })
      : finishSignIn(invitationAddress ?? redirectUrl, appSettings?.defaults?.redirect);

  const acceptInvitation = async () => {
    if (!invitationToken) return;

    if (judgesSession && passflow.hostedSession) {
      setPersonCheck('checking');
      const person = await checkPerson(passflow.hostedSession, shownTo.current);
      const now = passflow.hostedSession.state;
      if (person === 'changed' && now.status === 'signed-in' && isText(now.session.account)) {
        shownTo.current = now.session.sub;
        setPersonCheck('switched');
        return;
      }
      setPersonCheck(person === 'changed' ? 'changed' : 'none');
      if (person !== 'same') return;
    }
    const answer = await joinInvite(invitationToken);
    if (!answer) return;
    // An account the server has not verified an address for gets an emailed code before the join completes.
    if (emailCode.enter(answer)) return;

    await finishJoin(answer);
  };

  const verifyEmailCode = async (code: string) => {
    const answer = await emailCode.verify(code);
    if (answer) await finishJoin(answer);
  };

  // Somebody is signed in, so a provider that asks for the sign-in itself would not show these forms.
  const navigateToSignIn = () => {
    gate?.signInAgain();
    leaveStep(withoutRedirectErrors(searchSource.read()));
  };
  const navigateToSignUp =
    signUpPath === null
      ? undefined
      : () => {
          gate?.signInAgain();
          navigate({ to: signUpPath, search: withoutRedirectErrors(searchSource.read()) });
        };

  if (ending !== 'none') {
    const signInAgain = () => leaveStep(undefined, { dropInvitation: true });
    return <SignInEndingScreen ending={ending} onRetry={retry} onSignInAgain={signInAgain} />;
  }

  const chrome: LoginScreenChrome = {
    title: `You've been invited to join ${tenantName}.`,
    subtitle: 'Review the invitation before continuing.',
    customCss: currentStyles?.custom_css,
    customLogo: currentStyles?.logo_url,
    customLogoAlt: logoAlt(loginAppTheme?.application_name),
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

  const checkError =
    personCheck === 'changed' ? personChangedMessage : personCheck === 'switched' ? personSwitchedMessage : undefined;

  return (
    <LoginScreen
      chrome={chrome}
      state={{
        kind: 'invitation',
        identity: judgesSession ? account : accountOfIdToken(parsedTokenCache?.id_token),
        withoutIdentity: judgesSession && !account,
        personChanged: personCheck === 'changed',
        inviterName: inviterName || undefined,
        busy: isLoading || personCheck === 'checking',
        error: checkError ?? (isError ? error : null),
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
