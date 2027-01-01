import { parseToken, type Token } from '@passflow/core';
import { type FC, useContext } from 'react';
import * as Yup from 'yup';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { hasFollowedOIDCRedirect } from '@/components/provider/passflow-provider';
import { LoginScreen, type LoginScreenChrome, type LoginScreenState } from '@/components/ui';
import { NavigationContext, PassflowContext, routes, useSearchSource } from '@/context';
import { withHydration } from '@/hocs/with-hydration';
import { useAppSettings, useNavigation, usePassflow, useResetPassword, useSignInEnding } from '@/hooks';
import { useLeaveStep } from '@/hooks/use-leave-step';
import {
  finishElsewhereMessage,
  leaveSearch,
  routeToSecondFactor,
  undefinedOnCatch,
  useUrlParams,
  withPromptLogin,
} from '@/utils';
import { logoAlt } from '@/utils/logo-alt';
import { type RedirectUrlProps, redirectUrlOf } from '@/utils/redirect-url';
import { readParentChallengeIdFromURL } from '@/utils/url-params';
import '@/styles/index.css';

const searchParamsResetPasswordSchema = Yup.object().shape({
  token: Yup.string().required(),
});

type TResetPassword = RedirectUrlProps & {
  twoFactorVerifyPath?: string;
  /** Where `Back to sign in` goes once the password is saved. */
  signInPath?: string;
};

/**
 * The reset link's claims. A registration continuation link (an account started by email whose code budget ran out)
 * carries `registration_continuation` and no `redirect_url`.
 */
type ResetToken = Token & {
  redirect_url?: string;
  registration_continuation?: string;
};

const ResetPasswordScreen: FC<TResetPassword> = ({
  twoFactorVerifyPath = routes.two_factor_verify.path,
  signInPath = routes.signin.path,
  ...names
}) => {
  const redirectUrl = redirectUrlOf(names);
  const passflow = usePassflow();
  const { fetch, error, isError, isLoading, isPasswordChanged, isPasswordSaved, isSignInFromApp, isSignInRefused, emailCode } =
    useResetPassword();
  const { navigate } = useNavigation();
  const { gate } = useContext(NavigationContext);
  const { ending, retry, finishSignIn } = useSignInEnding();
  const searchSource = useSearchSource();
  const leaveStep = useLeaveStep(signInPath);
  const issuedAddress = useContext(PassflowContext)?.hosted?.issuedAddress;
  const { get } = useUrlParams();
  const { appSettings, passwordPolicy, currentStyles, isError: isErrorApp, error: errorApp, loginAppTheme } = useAppSettings();

  if (isErrorApp) throw new Error(errorApp);

  const params = {
    token: get('token'),
  };

  try {
    searchParamsResetPasswordSchema.validateSync(params, { abortEarly: false });
  } catch {
    throw new Error('Invalid reset token.');
  }

  const { token: resetToken } = params;
  const resetTokenData = resetToken ? (undefinedOnCatch(parseToken)(resetToken) as ResetToken | undefined) : undefined;
  const isContinuation = Boolean(resetTokenData?.registration_continuation);

  // A user with 2FA is signed in only once the second factor passes; an OIDC parent's redirect wins over ours.
  const completeSignIn = async (answerRedirectUrl?: string) => {
    const search = searchSource.read();
    // The reset token leaves the address here: after a reload the live session of another person must not finish the request.
    const kept = readParentChallengeIdFromURL() ? withPromptLogin(search) : search;
    if (routeToSecondFactor(passflow, navigate, twoFactorVerifyPath, kept)) return;
    if (hasFollowedOIDCRedirect()) return;
    await finishSignIn(answerRedirectUrl ?? resetTokenData?.redirect_url ?? redirectUrl, appSettings?.defaults?.redirect);
  };

  const savePassword = async (password: string) => {
    // The token goes along explicitly: core would otherwise read it from the address bar, which a hash or memory
    // router does not keep.
    if (await fetch(password, resetToken ?? undefined)) await completeSignIn();
  };

  const verifyEmailCode = async (code: string) => {
    const answer = await emailCode.verify(code);
    if (!answer) return;
    // With a hosted session the end of the sign-in reads the address from here, also after a second factor.
    if (issuedAddress && answer.redirect_url) issuedAddress.current = { address: answer.redirect_url };
    await completeSignIn(answer.redirect_url);
  };

  const backToSignIn = () => {
    emailCode.cancel();
    leaveStep(leaveSearch(searchSource.read()));
  };

  const logIn = () => {
    // A session from before the reset must not skip the form.
    gate?.signInAgain();
    backToSignIn();
  };

  const chrome: LoginScreenChrome = {
    title: isContinuation ? 'Create your password' : 'Reset password',
    subtitle: isContinuation ? 'Finish creating your account' : 'Let’s get you back in.',
    variant: 'reset-password',
    customCss: currentStyles?.custom_css,
    customLogo: currentStyles?.logo_url,
    customLogoAlt: logoAlt(loginAppTheme?.application_name),
    removeBranding: loginAppTheme?.remove_passflow_logo,
  };

  const { step } = emailCode;

  const state: LoginScreenState =
    isPasswordChanged || isSignInRefused
      ? {
          kind: 'status',
          ...(isSignInRefused
            ? { tone: 'info', infoIcon: 'info', message: error }
            : { tone: 'success', message: 'Log in with your new password.' }),
          primaryAction: { label: 'Log in', onClick: logIn },
        }
      : step.kind === 'code'
        ? {
            // No resend: the reset link is spent once the password is saved.
            kind: 'email-code',
            message: step.message,
            error: emailCode.error,
            busy: emailCode.isVerifying,
            secondaryAction: { label: 'Back to sign in', onClick: backToSignIn },
            onSubmit: (code) => void verifyEmailCode(code),
          }
        : step.kind === 'link'
          ? {
              kind: 'status',
              tone: 'info',
              message: step.message,
              primaryAction: { label: 'Back to sign in', onClick: backToSignIn },
            }
          : isSignInFromApp
            ? { kind: 'status', tone: 'success', message: error }
            : isPasswordSaved
              ? {
                  kind: 'status',
                  tone: 'info',
                  message: error,
                  primaryAction: { label: 'Back to sign in', onClick: backToSignIn },
                }
              : isError && error === finishElsewhereMessage
                ? { kind: 'status', tone: 'error', message: error }
                : {
                    kind: 'new-password',
                    passwordPolicy,
                    hint: isContinuation
                      ? 'Choose a password to finish creating your account.'
                      : 'Enter your new password below.',
                    error: isError ? error : null,
                    busy: isLoading,
                    submitLabel: isContinuation ? 'Create account' : 'Save new password',
                    onSubmit: (password) => void savePassword(password),
                  };

  if (ending !== 'none') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  const heading: Pick<LoginScreenChrome, 'title' | 'subtitle'> =
    isPasswordChanged || isSignInRefused
      ? { title: 'Your password is changed', subtitle: undefined }
      : step.kind === 'code'
        ? { title: 'Verify your email', subtitle: 'Enter the code to finish signing in' }
        : step.kind === 'link'
          ? { title: 'Check your email', subtitle: undefined }
          : isPasswordSaved
            ? { title: 'Password saved', subtitle: undefined }
            : { title: chrome.title, subtitle: chrome.subtitle };

  return <LoginScreen chrome={{ ...chrome, ...heading }} state={state} />;
};

export const ResetPassword = withHydration(ResetPasswordScreen);
