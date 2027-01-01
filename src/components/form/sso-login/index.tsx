import { type FC, useContext } from 'react';
import { ErrorComponent } from '@/components/error';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { LoginScreen, type LoginScreenProps } from '@/components/ui';
import { HostedFlowContext, PassflowContext } from '@/context';
import { withError } from '@/hocs';
import { useAntiBot, useAppSettings, useEmailCodeStep, useProvider } from '@/hooks';
import { useCompanyRefusal } from '@/hooks/use-company-refusal';
import { useFormOnReload } from '@/hooks/use-form-on-reload';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { useSsoLoginPage } from '@/hooks/use-sso-login-page';
import { useSsoStart } from '@/hooks/use-sso-start';
import { authRedirectErrorFrom, getUrlErrors, hostedLandingUrl, passwordlessSignInFailedMessage } from '@/utils';
import { ssoLoginPageNotFoundMessage } from '@/utils/auth-error';
import { withLoginGateText } from '@/utils/login-gate-text';
import { useEmailCodeScreen } from '../signin/use-email-code-screen';
import { useSignInCompletion } from '../signin/use-sign-in-completion';

type SsoLoginProps = { connectionId: string; twoFactorVerifyPath: string };

const SsoLoginScreen: FC<SsoLoginProps> = ({ connectionId, twoFactorVerifyPath }) => {
  const { appSettings, createTenantForNewUser, loginAppTheme, isError, error: settingsError } = useAppSettings();
  if (isError) throw new Error(settingsError);

  const appChrome = useLoginChrome();
  const antiBot = useAntiBot(appSettings);
  const context = useContext(PassflowContext);
  const place = useContext(HostedFlowContext)?.place;
  const { state: page, retry: readAgain } = useSsoLoginPage(connectionId);
  const { ending, retry, completeSignIn } = useSignInCompletion(undefined, undefined, twoFactorVerifyPath);
  const emailCodeScreen = useEmailCodeScreen(useEmailCodeStep(), () => completeSignIn());

  const { ssoWithRedirect } = useProvider(undefined, createTenantForNewUser);
  const { error, pendingId, startSso } = useSsoStart((id) => {
    const appId = context?.state.appId;
    // Back to this page, not to the address its login ends at: a step may still be owed.
    const redirectUrl = appId && place ? hostedLandingUrl(appId, { kind: 'none' }, place) : undefined;
    ssoWithRedirect(id, { redirectUrl });
  });

  const hasFailedLanding = context?.hosted?.landing.kind === 'failed';
  useFormOnReload(hasFailedLanding);
  const refusal = useCompanyRefusal();
  const { error: urlError } = getUrlErrors();
  const failedMessage = hasFailedLanding ? passwordlessSignInFailedMessage : null;
  const returnError =
    refusal?.message ?? (urlError ? withLoginGateText(authRedirectErrorFrom(urlError), appSettings) : failedMessage);

  if (ending !== 'none') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  const appName = loginAppTheme?.application_name?.trim();
  const screen = (): Pick<LoginScreenProps, 'chrome' | 'state'> => {
    if (emailCodeScreen) return emailCodeScreen;
    switch (page.kind) {
      case 'loading':
        return {
          chrome: { title: 'Sign in' },
          state: { kind: 'status', tone: 'working', message: 'One moment.', testId: 'sso-login-loading' },
        };
      case 'not-found':
        return {
          chrome: { title: 'Sign-in page not found' },
          state: { kind: 'status', tone: 'error', message: ssoLoginPageNotFoundMessage, testId: 'sso-login-not-found' },
        };
      case 'failed':
        return {
          chrome: { title: 'Sign in' },
          state: {
            kind: 'status',
            tone: 'error',
            message: page.message,
            recoverable: true,
            onRetry: readAgain,
            testId: 'sso-login-failed',
          },
        };
      case 'ready':
        return {
          chrome: {
            title: page.company ?? page.connection.name,
            subtitle: appName ? `Sign in to ${appName}` : undefined,
          },
          state: {
            kind: 'sso',
            connections: [page.connection],
            pendingId,
            error: error ?? (pendingId ? null : returnError),
            testId: 'sso-login',
            onStart: startSso,
          },
        };
    }
  };
  const { chrome, state } = screen();

  return <LoginScreen chrome={{ ...appChrome, ...chrome }} state={state} antiBot={antiBot} />;
};

/** A company's own login page: its name, one button, and no other way to sign in. */
export const SsoLogin = withError(SsoLoginScreen, ErrorComponent);
