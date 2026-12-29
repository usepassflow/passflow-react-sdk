import {
  type InternalStrategyChallenge,
  type PassflowAuthOptions,
  type PassflowFederatedAuthPayload,
  type PassflowPasskeyAuthenticateStartPayload,
  type PassflowPasswordlessResponse,
  type PassflowPasswordlessSignInPayload,
  type PassflowSecurityKeyAuthenticateStartPayload,
  type PassflowSignInPayload,
  Providers,
} from '@passflow/core';
import { phone } from 'phone';
import queryString from 'query-string';
import type { FC } from 'react';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ErrorComponent } from '@/components/error';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { hasFollowedOIDCRedirect, readParentChallengeIdFromURL } from '@/components/provider/passflow-provider';
import {
  type LoginCredentialsValues,
  type LoginMethodConfig,
  LoginScreen,
  type LoginScreenChrome,
  type LoginScreenState,
} from '@/components/ui';
import { HostedFlowContext, PassflowContext, routes, useSearchSource } from '@/context';
import { withError, withHydration } from '@/hocs';
import {
  type GoogleNativeResult,
  useAntiBot,
  useAppSettings,
  useGoogleNative,
  useNavigation,
  usePassflow,
  usePasswordlessComplete,
  useProvider,
  useSignIn,
  useSignInEnding,
} from '@/hooks';
import { useAuthAgentTools } from '@/hooks/use-auth-agent-tools';
import { useEnterpriseSso } from '@/hooks/use-enterprise-sso';
import { useFederatedStartError } from '@/hooks/use-federated-start-error';
import { useGooglePageOpen } from '@/hooks/use-google-native';
import { useReloadWhenRequestIsOver } from '@/hooks/use-reload-when-request-is-over';
import type { AuthUiError, FederatedLanding } from '@/types';
import {
  type AuthMethods,
  authRedirectErrorFrom,
  canSignInWithSecurityKey,
  emailRegex,
  getAuthMethods,
  getIdentityLabel,
  getInvitationAuthChrome,
  getPasswordlessData,
  getUrlErrors,
  isSignUpClosed,
  passwordChangeRequiredReason,
  routeToSecondFactor,
  securityKeyIdentifierFrom,
  urlWithoutParentChallenge,
  useUrlParams,
  withoutRedirectErrors,
  withPromptLogin,
} from '@/utils';
import {
  AGENT_TOOL_OPTIONS,
  AGENT_TOOL_TEXT,
  credentialsFromIdentity,
  passwordlessStartAnswer,
  signInAnswer,
} from '@/utils/agent-tools';
import {
  emailSharedUnverifiedResetMessage,
  enterpriseContinueLabel,
  enterpriseEmailLabel,
  enterpriseEmailStepSubtitle,
  enterpriseEmailStepTitle,
  enterpriseNotAvailableMessage,
  enterprisePickerListLabel,
  enterprisePickerTitle,
  enterpriseUseDifferentEmailLabel,
  twoFactorBackToSignInLabel,
} from '@/utils/auth-error';
import { hasEnterpriseConnections } from '@/utils/enterprise-connections';
import { logoAlt } from '@/utils/logo-alt';
import { type RedirectUrlProps, redirectUrlOf } from '@/utils/redirect-url';

const SIGN_IN_IN_PROGRESS = { text: AGENT_TOOL_TEXT.signInInProgress, isError: true };

const getLoginMethodConfig = (authMethods: AuthMethods): LoginMethodConfig => {
  const identities: LoginMethodConfig['identities'] = [];

  if (authMethods.hasSignInEmailMethods || authMethods.hasSignInUsernameMethods) {
    const label = getIdentityLabel(authMethods, 'label') ?? 'Email or username';
    identities.push({
      id: 'email_or_username',
      label,
      selectLabel: getIdentityLabel(authMethods, 'button') ?? 'Use email',
      requiredMessage: `${label} is required`,
      format: authMethods.hasSignInEmailMethods && !authMethods.hasSignInUsernameMethods ? 'email' : undefined,
      password: authMethods.internal.email.password || authMethods.internal.username.password,
      passwordlessLabel: getPasswordlessData(authMethods, 'email_or_username')?.label,
    });
  }

  if (authMethods.hasSignInPhoneMethods) {
    identities.push({
      id: 'phone',
      label: 'Phone number',
      selectLabel: 'Use phone',
      requiredMessage: 'Phone number is required',
      password: authMethods.internal.phone.password,
      passwordlessLabel: getPasswordlessData(authMethods, 'phone')?.label,
    });
  }

  return {
    identities,
    passkey: authMethods.passkey,
    providers: authMethods.fim.providers,
  };
};

export type TSignIn = RedirectUrlProps & {
  relyingPartyId?: string;
  federatedDisplayMode?: 'modal' | 'redirect';
  federatedLanding?: FederatedLanding;
  /** Null: no link to it. */
  signUpPath?: string | null;
  verifyOTPPath?: string;
  verifyMagicLinkPath?: string;
  /** Null: no link to it. */
  forgotPasswordPath?: string | null;
  twoFactorVerifyPath?: string;
};

const SignInFormScreen: FC<TSignIn> = ({
  relyingPartyId = window.location.hostname,
  federatedLanding,
  signUpPath = routes.signup.path,
  verifyOTPPath = routes.verify_otp.path,
  verifyMagicLinkPath = routes.verify_magic_link.path,
  forgotPasswordPath = routes.forgot_password.path,
  twoFactorVerifyPath = routes.two_factor_verify.path,
  ...names
}) => {
  const redirectUrl = redirectUrlOf(names);
  const passflow = usePassflow();
  const { navigate } = useNavigation();
  const { ending, retry, finishSignIn, showStartFromApp } = useSignInEnding();
  const hosted = useContext(PassflowContext)?.hosted;
  const judgesSession = hosted?.pageSession !== undefined;
  // This form can stand over a target it cannot end at only after a redirect error: then no provider is started.
  const hasInvalidTarget = useContext(HostedFlowContext)?.target.kind === 'invalid';
  const searchSource = useSearchSource();
  const {
    appSettings,
    scopes,
    createTenantForNewUser,
    passwordPolicy,
    currentStyles,
    isError: isErrorApp,
    error: errorApp,
    loginAppTheme,
  } = useAppSettings();
  const { federatedWithRedirect } = useProvider(redirectUrl, createTenantForNewUser, federatedLanding);

  if (isErrorApp) throw new Error(errorApp);

  const authMethods = useMemo(() => getAuthMethods(appSettings?.auth_strategies), [appSettings]);
  const loginMethods = useMemo(() => getLoginMethodConfig(authMethods), [authMethods]);
  const { error: errorUrl, message: messageUrl } = getUrlErrors();

  // On a page that judges the hosted session the error shows on the form instead.
  if (errorUrl && !judgesSession) {
    console.error('[passflow] sign-in redirect returned an error', { error: errorUrl, message: messageUrl });
    throw new Error(authRedirectErrorFrom(errorUrl));
  }

  const { get } = useUrlParams({ invite_token: '' });
  const inviteToken = get('invite_token');
  const invitationChrome = getInvitationAuthChrome(inviteToken, 'sign-in');
  // The identifier of the password sign-in in flight, carried to forgot-password if the password must change.
  const passwordIdentityRef = useRef<Pick<PassflowSignInPayload, 'email' | 'username' | 'phone'>>({});
  // With no way to a new password, the server's message shows on the form.
  const goToPasswordReset =
    forgotPasswordPath === null
      ? undefined
      : () => {
          const identity = passwordIdentityRef.current;
          const params = new URLSearchParams(withoutRedirectErrors(searchSource.read()));
          for (const name of ['email', 'username', 'phone']) params.delete(name);
          navigate({
            to: forgotPasswordPath,
            search: queryString.stringify({
              ...Object.fromEntries(params.entries()),
              ...identity,
              default_method: identity.phone ? 'phone' : 'email_or_username',
              reason: passwordChangeRequiredReason,
            }),
          });
        };
  // The email link confirms the email, and so does a password reset: the ways into an account whose email is shared and
  // unconfirmed.
  const confirmSharedEmail = (options?: PassflowAuthOptions) => {
    if (!authMethods.internal.email.magicLink) return forgotPasswordPath !== null && emailSharedUnverifiedResetMessage;
    const { email } = passwordIdentityRef.current;
    if (!email) return false;
    void submitPasswordless({ email, scopes }, 'email_or_username', 'magic_link', options);
    return true;
  };
  const { fetch, isError, error, readError, reset, cancelPasskey, isLoading, pendingOperation, emailCode } = useSignIn({
    onPasswordChangeRequired: goToPasswordReset,
    onEmailSharedUnverified: confirmSharedEmail,
  });
  // A redirect that landed here and owes an emailed code: the step opens before the first paint.
  const landing = hosted?.landing;
  useLayoutEffect(() => {
    if (landing?.kind !== 'email-code') return;
    emailCode.enter({ email_verification_required: true, challenge_id: landing.challengeId }, { canResend: false });
  }, [landing, emailCode.enter]);
  // The step lives in memory only. After a reload the form must show, not the end of an older live session.
  const owesEmailCode = judgesSession && emailCode.step.kind === 'code';
  useEffect(() => {
    const search = searchSource.read();
    if (!owesEmailCode || new URLSearchParams(search).get('prompt') === 'login') return;
    searchSource.write(withPromptLogin(search), { replace: true });
  }, [owesEmailCode, searchSource]);
  const leaveEmailCode = () => {
    emailCode.cancel();
    hosted?.clearLanding();
  };
  const passwordlessComplete = usePasswordlessComplete();
  const google = useGoogleNative(redirectUrl, createTenantForNewUser, federatedLanding);
  // A social button's start: a start core could not make shows its message on the form.
  const providerStart = useFederatedStartError();
  // Google's own error, or at first the one the redirect to this page came back with.
  const [startError, setStartError] = useState<AuthUiError | null>(() =>
    errorUrl ? { message: authRedirectErrorFrom(errorUrl, Boolean(hosted?.invitationReturn.current)), scope: 'form' } : null,
  );

  /** Starts every explicit sign-in action, from the screen or an agent tool. `false`: a sign-in is in progress. */
  const beginExplicit = (): boolean => {
    if (google.isPending()) return false;
    google.cancelAuto();
    setStartError(null);
    providerStart.clear();
    return true;
  };

  const oidcLayerOwnsRedirect = (): boolean => {
    if (hasFollowedOIDCRedirect()) return true;
    if (readParentChallengeIdFromURL()) {
      console.error(
        '[passflow] login took the legacy token path while parent_challenge_id is present on the URL — the OIDC interceptor did not engage and the RP redirect will not happen',
      );
    }
    return false;
  };

  // `requested` is the server's own target when the answer names one, as a passwordless completion does.
  const completeAuthentication = async (requested: string | undefined = redirectUrl) => {
    if (routeToSecondFactor(passflow, navigate, twoFactorVerifyPath ?? routes.two_factor_verify.path, searchSource.read()))
      return;
    if (oidcLayerOwnsRedirect()) return;
    await finishSignIn(requested, appSettings?.defaults?.redirect);
  };

  // Resolves as soon as the outcome is known: the completion it starts may leave the page, and an agent tool still
  // needs its answer.
  const submitPassword = async (userPayload: PassflowSignInPayload, options?: PassflowAuthOptions) => {
    const payload = {
      ...userPayload,
      ...(inviteToken && { invite_token: inviteToken }),
    } as PassflowSignInPayload;

    const { email, username, phone: phoneNumber } = userPayload;
    passwordIdentityRef.current = {
      ...(email && { email }),
      ...(username && { username }),
      ...(phoneNumber && { phone: phoneNumber }),
    };
    const status = await fetch(payload, 'password', options);
    if (status) void completeAuthentication();
    return status;
  };

  const submitPasskey = async (passkeyPayload: PassflowPasskeyAuthenticateStartPayload) => {
    const payload = {
      ...passkeyPayload,
      ...(inviteToken && { invite_token: inviteToken }),
    } as PassflowPasskeyAuthenticateStartPayload;

    passwordIdentityRef.current = {};
    const response = await fetch(payload, 'passkey');
    if (response) await completeAuthentication();
  };

  const startPasswordless = async (
    userPayload: Partial<PassflowPasswordlessSignInPayload>,
    method: LoginCredentialsValues['method'],
    options?: PassflowAuthOptions,
    challengeType: InternalStrategyChallenge | undefined = getPasswordlessData(authMethods, method)?.challengeType,
  ) => {
    const payload = {
      ...userPayload,
      challenge_type: challengeType,
      create_tenant: createTenantForNewUser,
      ...(redirectUrl && { redirect_url: redirectUrl }),
      ...(inviteToken && { invite_token: inviteToken }),
    } as PassflowPasswordlessSignInPayload;

    passwordIdentityRef.current = {};
    return { payload, challengeType, response: await fetch(payload, 'passwordless', options) };
  };

  const submitPasswordless = async (
    userPayload: Partial<PassflowPasswordlessSignInPayload>,
    method: LoginCredentialsValues['method'],
    challengeOverride?: InternalStrategyChallenge,
    options?: PassflowAuthOptions,
  ) => {
    const { payload, challengeType, response } = await startPasswordless(userPayload, method, options, challengeOverride);
    if (!response) return;

    // The match code is shown only by the tab holding it: it never goes in a URL.
    const { match_code: _matchCode, ...startAnswer } = response as PassflowPasswordlessResponse;
    const params = new URLSearchParams(searchSource.read());
    // The attempt's own address is the one sent at start, not one left on this page's URL.
    params.delete('redirect_url');
    // The next screen reads the email first: one left there would stand in for the phone number typed now.
    if (userPayload.phone) params.delete('email');
    const newParams = queryString.stringify({
      ...Object.fromEntries(params.entries()),
      ...payload,
      ...startAnswer,
      type: 'passwordless',
      challenge_type: challengeType,
      create_tenant: createTenantForNewUser,
    });

    if (challengeType === 'otp') navigate({ to: verifyOTPPath ?? routes.verify_otp.path, search: newParams, fromForm: true });
    if (challengeType === 'magic_link')
      navigate({ to: verifyMagicLinkPath ?? routes.verify_magic_link.path, search: newParams });
  };

  const handlePassword = (values: LoginCredentialsValues, options?: PassflowAuthOptions) => {
    const isEmail = Boolean(values.emailOrUsername.match(emailRegex));
    const isUsername = values.method === 'email_or_username' && !isEmail && values.emailOrUsername.length > 0;
    const validatedPhone = phone(values.phone);
    const payload = {
      ...(isEmail && { email: values.emailOrUsername }),
      ...(isUsername && { username: values.emailOrUsername }),
      ...(validatedPhone.isValid && { phone: validatedPhone.phoneNumber }),
      scopes,
      password: values.password,
    };

    return submitPassword(payload as PassflowSignInPayload, options);
  };

  const passwordlessPayloadFrom = (values: LoginCredentialsValues) => {
    const email = values.emailOrUsername;
    const validatedPhone = phone(values.phone);
    return {
      ...(emailRegex.test(email) && { email }),
      ...(validatedPhone.isValid && { phone: validatedPhone.phoneNumber }),
      scopes,
    } as Partial<PassflowPasswordlessSignInPayload>;
  };

  const handlePasswordless = async (values: LoginCredentialsValues) => {
    await submitPasswordless(passwordlessPayloadFrom(values), values.method);
  };

  const handlePasskey = async () => {
    await submitPasskey({ relying_party_id: relyingPartyId, scopes });
  };

  const handleSecurityKey = async (values: LoginCredentialsValues) => {
    const identifier = securityKeyIdentifierFrom(values, authMethods.hasSignInUsernameMethods);
    if (!identifier) return;
    const payload = {
      ...identifier,
      relying_party_id: relyingPartyId,
      scopes,
      ...(inviteToken && { invite_token: inviteToken }),
    } as PassflowSecurityKeyAuthenticateStartPayload;

    passwordIdentityRef.current = {};
    if (await fetch(payload, 'security-key')) await completeAuthentication();
  };

  // A click and a page-open attempt end the same way for the same answer.
  const handleGoogleResult = (result: GoogleNativeResult) => {
    switch (result.status) {
      // Under an OIDC parent the interceptor has already followed the answer, and this stops there.
      case 'signed-in':
      // The second factor is routed to first.
      case 'two-factor-required':
        void completeAuthentication();
        return;
      case 'email-code-required':
        emailCode.enter(result.answer, { canResend: false });
        return;
      case 'failed':
        setStartError(result.error);
        return;
      case 'fallback':
      case 'dismissed':
      case 'none':
        return;
      default:
        return result satisfies never;
    }
  };

  const handleProvider = (provider: PassflowFederatedAuthPayload['provider'], options?: PassflowAuthOptions) => {
    if (hasInvalidTarget) {
      showStartFromApp();
      return;
    }
    if (provider !== Providers.google) {
      federatedWithRedirect(provider, inviteToken ?? undefined, options);
      return;
    }
    reset();
    void google.signIn(inviteToken ?? undefined, options).then(handleGoogleResult);
  };

  // The emailed code answers like a sign-in: the same 2FA, OIDC and redirect path follows.
  const verifyEmailCode = async (code: string) => {
    if (!(await emailCode.verify(code))) return;
    // The code is spent: the way back to this screen must not open it again.
    hosted?.clearLanding();
    await completeAuthentication();
  };

  const resendEmailCode = async () => {
    if (await emailCode.resend()) await completeAuthentication();
  };

  const antiBot = useAntiBot(appSettings);
  const formError = isError ? error : providerStart.error ? { message: providerStart.error, scope: 'form' as const } : null;
  const shownError = startError ?? formError;
  useReloadWhenRequestIsOver(shownError?.startAgain === true);

  // An SSO connection starts like a social provider, so it carries the same redirect, scopes and invite token, plus the
  // email as the login hint.
  const sso = useEnterpriseSso((provider, loginHint) =>
    hasInvalidTarget ? showStartFromApp() : federatedWithRedirect(provider, inviteToken ?? undefined, undefined, loginHint),
  );
  // Whether the SSO entry shows: only for an app with an SSO connection.
  const showSsoEntry = hasEnterpriseConnections(appSettings);

  const shown = ending === 'none' && emailCode.step.kind === 'none' && sso.step.kind === 'idle';
  // Settings may still be loading: the link shows once they say sign-up is open.
  const signUpLink =
    appSettings && signUpPath !== null && !isSignUpClosed(appSettings)
      ? { to: signUpPath, search: withoutRedirectErrors(searchSource.read()) }
      : undefined;

  // An agent runs the same handlers as the screen. A passwordless start stays on this page, so the code can be
  // completed through the tools registered here. Disabled controls do not stop a tool, so each action checks first.
  useAuthAgentTools({
    flow: 'sign-in',
    appSettings,
    authMethods,
    actions: {
      password: async ({ identity, password }) => {
        if (!beginExplicit()) return SIGN_IN_IN_PROGRESS;
        return signInAnswer(await handlePassword(credentialsFromIdentity(identity, password), AGENT_TOOL_OPTIONS), readError());
      },
      startPasswordless: async ({ identity }) => {
        if (!beginExplicit()) return SIGN_IN_IN_PROGRESS;
        const values = credentialsFromIdentity(identity);
        const start = await startPasswordless(passwordlessPayloadFrom(values), values.method, AGENT_TOOL_OPTIONS);
        return passwordlessStartAnswer(identity.value, start, readError());
      },
      completePasswordless: async ({ challengeId, code }) => {
        if (!beginExplicit()) return SIGN_IN_IN_PROGRESS;
        const response = await passwordlessComplete.fetch(
          { challenge_id: challengeId, challenge_type: 'otp', otp: code },
          AGENT_TOOL_OPTIONS,
        );
        if (!response) return { text: passwordlessComplete.readError() || AGENT_TOOL_TEXT.failed, isError: true };
        const outcome = passflow.isTwoFactorVerificationRequired() ? 'two-factor-required' : 'signed-in';
        void completeAuthentication(response.redirect_url);
        return signInAnswer(outcome, null);
      },
      startSocial: async ({ provider }) => {
        if (!beginExplicit()) return SIGN_IN_IN_PROGRESS;
        handleProvider(provider, AGENT_TOOL_OPTIONS);
        return { text: AGENT_TOOL_TEXT.social(provider) };
      },
      openOtherForm:
        signUpLink &&
        (() => {
          if (!shown || isLoading || !beginExplicit()) return SIGN_IN_IN_PROGRESS;
          navigate(signUpLink);
          return { text: AGENT_TOOL_TEXT.otherForm('sign-up') };
        }),
    },
  });

  useGooglePageOpen(google, shown, handleGoogleResult);

  // The application name set in the admin panel's Login Appearance.
  const appName = loginAppTheme?.application_name?.trim();
  const chrome: LoginScreenChrome = {
    title: invitationChrome?.title ?? 'Sign In to your account',
    subtitle: invitationChrome?.subtitle ?? (appName ? `To ${appName}` : undefined),
    variant: 'sign-in',
    customCss: currentStyles?.custom_css,
    customLogo: currentStyles?.logo_url,
    customLogoAlt: logoAlt(loginAppTheme?.application_name),
    removeBranding: loginAppTheme?.remove_passflow_logo,
  };

  if (ending !== 'none') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  const { step } = emailCode;

  if (step.kind !== 'none') {
    // The server does not answer a sign-in with a link today; the state is mapped anyway.
    const stepState: LoginScreenState =
      step.kind === 'code'
        ? {
            kind: 'email-code',
            message: step.message,
            error: emailCode.error,
            busy: emailCode.isVerifying,
            resend: emailCode.canResend
              ? {
                  restartKey: step.challengeId,
                  busy: emailCode.isResending,
                  onResend: () => void resendEmailCode(),
                }
              : undefined,
            secondaryAction: { label: 'Use a different account', onClick: leaveEmailCode },
            onSubmit: (code) => void verifyEmailCode(code),
          }
        : {
            kind: 'status',
            tone: 'info',
            message: step.message,
            primaryAction: { label: 'Back to sign in', onClick: leaveEmailCode },
          };

    return (
      <LoginScreen
        chrome={{
          ...chrome,
          title: step.kind === 'code' ? 'Verify your email' : 'Check your email',
          subtitle: step.kind === 'code' ? 'Enter the code to finish signing in' : 'Follow the link to finish signing in',
        }}
        state={stepState}
        antiBot={antiBot}
      />
    );
  }

  const ssoStep = sso.step;

  if (ssoStep.kind !== 'idle') {
    const backToSignIn = { label: twoFactorBackToSignInLabel, onClick: sso.close };
    const useDifferentEmail = { label: enterpriseUseDifferentEmailLabel, onClick: sso.back };
    const ssoState: LoginScreenState =
      ssoStep.kind === 'email'
        ? {
            kind: 'sso',
            step: 'email',
            label: enterpriseEmailLabel,
            submitLabel: enterpriseContinueLabel,
            busy: ssoStep.busy,
            error: ssoStep.error,
            secondaryAction: backToSignIn,
            onSubmit: (email) => void sso.submitEmail(email),
          }
        : ssoStep.kind === 'picker'
          ? {
              kind: 'sso',
              step: 'picker',
              label: enterprisePickerListLabel,
              connections: ssoStep.connections.map(({ connection_id, display_name }) => ({
                id: connection_id,
                name: display_name,
              })),
              busy: ssoStep.busy,
              error: ssoStep.error,
              secondaryAction: useDifferentEmail,
              onSelect: sso.choose,
            }
          : {
              kind: 'status',
              tone: 'disabled',
              message: enterpriseNotAvailableMessage,
              primaryAction: useDifferentEmail,
              secondaryAction: backToSignIn,
            };

    return (
      <LoginScreen
        chrome={{
          ...chrome,
          title: ssoStep.kind === 'picker' ? enterprisePickerTitle : enterpriseEmailStepTitle,
          subtitle: ssoStep.kind === 'email' ? enterpriseEmailStepSubtitle : undefined,
        }}
        state={ssoState}
        antiBot={antiBot}
      />
    );
  }

  return (
    <LoginScreen
      chrome={chrome}
      antiBot={antiBot}
      state={{
        kind: 'credentials',
        methods: loginMethods,
        passwordPolicy,
        forcePasskey: Boolean(appSettings?.force_passwordless_login && authMethods.passkey),
        allowPasskeyToggle: true,
        busy: isLoading,
        pendingProvider: google.pending ? Providers.google : undefined,
        onCancel: isLoading && pendingOperation === 'passkey' ? cancelPasskey : undefined,
        primaryLabel: isLoading && pendingOperation === 'password' ? 'Signing in…' : 'Sign In',
        error: shownError,
        ...(forgotPasswordPath !== null && {
          forgotPassword: {
            to: forgotPasswordPath,
            getSearch: (method: LoginCredentialsValues['method'] | null) =>
              queryString.stringify({
                ...queryString.parse(withoutRedirectErrors(searchSource.read())),
                default_method: method,
              }),
          },
        }),
        ...(signUpLink && { footer: { prompt: "Don't have an account?", label: 'Sign Up', ...signUpLink } }),
        onPassword: (values) => {
          if (beginExplicit()) void handlePassword(values);
        },
        onPasswordless: (values) => {
          if (beginExplicit()) void handlePasswordless(values);
        },
        onPasskey: () => {
          if (beginExplicit()) void handlePasskey();
        },
        ...(canSignInWithSecurityKey(appSettings, authMethods.passkey) && {
          onSecurityKey: (values: LoginCredentialsValues) => {
            if (beginExplicit()) void handleSecurityKey(values);
          },
        }),
        onProvider: (provider) => {
          if (beginExplicit()) providerStart.start(() => handleProvider(provider));
        },
        ...(showSsoEntry && {
          onSso: () => {
            if (beginExplicit()) sso.open();
          },
        }),
        onReset: () => {
          reset();
          setStartError(null);
          providerStart.clear();
        },
        onStartAgain: () => window.location.assign(urlWithoutParentChallenge(window.location.href)),
      }}
    />
  );
};

export const SignInForm = withHydration(SignInFormScreen);

export const SignIn = withError(SignInFormScreen, ErrorComponent);
