import {
  type InternalStrategyChallenge,
  type PassflowAuthOptions,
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
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorComponent } from '@/components/error';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { type LoginCredentialsValues, type LoginMethodConfig, LoginScreen, type LoginScreenChrome } from '@/components/ui';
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
} from '@/hooks';
import { useAuthAgentTools } from '@/hooks/use-auth-agent-tools';
import { useCompanyLogin } from '@/hooks/use-company-login';
import { useCompanyRefusal } from '@/hooks/use-company-refusal';
import { useGooglePageOpen } from '@/hooks/use-google-native';
import { useReloadWhenRequestIsOver } from '@/hooks/use-reload-when-request-is-over';
import { useSsoStart } from '@/hooks/use-sso-start';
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
  securityKeyIdentifierFrom,
  setupErrorMessage,
  urlWithoutParentChallenge,
  useUrlParams,
  withoutRedirectErrors,
} from '@/utils';
import {
  AGENT_TOOL_OPTIONS,
  AGENT_TOOL_TEXT,
  companyLoginAnswer,
  credentialsFromIdentity,
  passwordlessStartAnswer,
  signInAnswer,
} from '@/utils/agent-tools';
import {
  companyAskErrors,
  companyLoginAddressMessage,
  companyOfferBeforeCodeMessage,
  companyOfferMessage,
  emailSharedUnverifiedResetMessage,
} from '@/utils/auth-error';
import { logoAlt } from '@/utils/logo-alt';
import { recoveryMethodsOf } from '@/utils/recovery-methods';
import { type RedirectUrlProps, redirectUrlOf } from '@/utils/redirect-url';
import { ssoOf } from '@/utils/sso';
import { useEmailCodeScreen } from './use-email-code-screen';
import { useSignInCompletion } from './use-sign-in-completion';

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
  /** The link shows when the app's settings on the server offer a way to recover an account. Null: no link. */
  accountRecoveryPath?: string | null;
  twoFactorVerifyPath?: string;
};

const SignInFormScreen: FC<TSignIn> = ({
  relyingPartyId = window.location.hostname,
  federatedLanding,
  signUpPath = routes.signup.path,
  verifyOTPPath = routes.verify_otp.path,
  verifyMagicLinkPath = routes.verify_magic_link.path,
  forgotPasswordPath = routes.forgot_password.path,
  accountRecoveryPath = routes.account_recovery.path,
  twoFactorVerifyPath = routes.two_factor_verify.path,
  ...names
}) => {
  const redirectUrl = redirectUrlOf(names);
  const passflow = usePassflow();
  const { navigate } = useNavigation();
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
  const { ending, retry, completeSignIn, showStartFromApp } = useSignInCompletion(
    redirectUrl,
    appSettings?.defaults?.redirect,
    twoFactorVerifyPath ?? routes.two_factor_verify.path,
  );
  const { federatedWithRedirect, ssoWithRedirect } = useProvider(redirectUrl, createTenantForNewUser, federatedLanding);

  if (isErrorApp) throw new Error(errorApp);

  const { isEnabled: hasSso, connections, isOnly } = ssoOf(appSettings);
  const authMethods = useMemo(() => getAuthMethods(isOnly ? [] : appSettings?.auth_strategies), [appSettings, isOnly]);
  const loginMethods = useMemo(() => getLoginMethodConfig(authMethods), [authMethods]);
  const { error: errorUrl, message: messageUrl } = getUrlErrors();
  const refusal = useCompanyRefusal();

  // On a page that judges the hosted session the error shows on the form instead, and so does a refusal that names the
  // company login.
  if (errorUrl && !refusal && !judgesSession) {
    console.error('[passflow] sign-in redirect returned an error', { error: errorUrl, message: messageUrl });
    throw new Error(authRedirectErrorFrom(errorUrl));
  }

  const { get, set } = useUrlParams({ invite_token: '' });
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
  const emailCodeScreen = useEmailCodeScreen(emailCode, () => completeSignIn());
  const passwordlessComplete = usePasswordlessComplete();
  const google = useGoogleNative(redirectUrl, createTenantForNewUser, federatedLanding);
  // The start of a social button or an SSO connection: one that core could not make shows its message on the form.
  const providerStart = useSsoStart((id, loginHint) =>
    ssoWithRedirect(id, { inviteToken: inviteToken ?? undefined, loginHint }),
  );
  const company = useCompanyLogin({ appSettings, open: (id, loginHint) => startConnection(id, loginHint) });
  // The email address of the last action, for the company login beside its error.
  const typedEmail = useRef<string | undefined>(undefined);
  // The address, not a button, started the connection.
  const [isAddressStart, setIsAddressStart] = useState(false);
  // Google's own error, or at first the one the redirect to this page came back with.
  const [startError, setStartError] = useState<AuthUiError | null>(
    () =>
      refusal ??
      (errorUrl
        ? { message: authRedirectErrorFrom(errorUrl, Boolean(hosted?.invitationReturn.current)), scope: 'form' }
        : null),
  );

  /** Starts every explicit sign-in action, from the screen or an agent tool. `false`: a sign-in is in progress. */
  const beginExplicit = (values?: LoginCredentialsValues): boolean => {
    if (google.isPending()) return false;
    google.cancelAuto();
    setStartError(null);
    providerStart.clear();
    company.clearOffer();
    typedEmail.current = values && emailRegex.test(values.emailOrUsername) ? values.emailOrUsername : undefined;
    setIsAddressStart(false);
    return true;
  };

  // Resolves as soon as the outcome is known: the completion it starts may leave the page, and an agent tool still
  // needs its answer. `company-login`: the login of the person's company opens in its place.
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
    const identifier = email ?? username ?? phoneNumber ?? '';
    if (company.openRequired(identifier)) {
      reset();
      return 'company-login';
    }
    const status = await fetch(payload, 'password', options);
    if (status) {
      void completeSignIn();
      return status;
    }
    const connectionId = readError()?.connectionId;
    if (connectionId && company.openRequired(identifier, connectionId)) {
      reset();
      return 'company-login';
    }
    askAfterRefusal();
    return status;
  };

  const askAfterRefusal = () => {
    const refused = readError();
    if (refused && !refused.connectionId) void company.ask(typedEmail.current, companyOfferMessage);
  };

  const submitPasskey = async (passkeyPayload: PassflowPasskeyAuthenticateStartPayload) => {
    const payload = {
      ...passkeyPayload,
      ...(inviteToken && { invite_token: inviteToken }),
    } as PassflowPasskeyAuthenticateStartPayload;

    passwordIdentityRef.current = {};
    const response = await fetch(payload, 'passkey');
    if (response) await completeSignIn();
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

  /** Asks before a code or a link is sent: that request does not always say that a company login is needed. */
  const askFirst = async (note: string) => {
    // The offer replaces the error of an earlier try.
    reset();
    const asked = await company.ask(typedEmail.current, note);
    if (asked === 'invalid-email' || asked === 'unavailable') setStartError(companyAskErrors[asked]);
    return asked;
  };

  const handlePasswordless = async (values: LoginCredentialsValues) => {
    if ((await askFirst(companyOfferBeforeCodeMessage)) !== 'none') return;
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
    if (await fetch(payload, 'security-key')) await completeSignIn();
    else askAfterRefusal();
  };

  // A click and a page-open attempt end the same way for the same answer.
  const handleGoogleResult = (result: GoogleNativeResult) => {
    switch (result.status) {
      // Under an OIDC parent the interceptor has already followed the answer, and this stops there.
      case 'signed-in':
      // The second factor is routed to first.
      case 'two-factor-required':
        void completeSignIn();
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

  const handleProvider = (provider: Providers, options?: PassflowAuthOptions) => {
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

  const startConnection = (id: string, loginHint?: string) => {
    if (hasInvalidTarget) showStartFromApp();
    else providerStart.startSso(id, loginHint);
  };

  // `connection=` in the address starts that connection. It leaves the address first, with the `iss` beside it, so Back from
  // the identity provider and a reload show the plain form. Beside an error it only leaves.
  const connection = get('connection');
  const startedConnection = useRef<string | null>(null);
  useEffect(() => {
    // The address changes only after this effect, which StrictMode runs twice.
    if (!appSettings || refusal || startedConnection.current === connection) return;
    startedConnection.current = connection;
    if (!connection) return;
    set({ connection: '', iss: '' }, { replace: true });
    if (errorUrl) return;
    beginExplicit();
    // The server refuses every start in an app with SSO off.
    if (!hasSso) {
      setStartError({ message: authRedirectErrorFrom('error.sso.unavailable'), scope: 'form' });
      return;
    }
    setIsAddressStart(true);
    startConnection(connection);
  }, [appSettings, connection]);
  const isStartingFromAddress =
    Boolean(appSettings && connection && !errorUrl && !refusal) || (isAddressStart && providerStart.pendingId !== undefined);

  const antiBot = useAntiBot(appSettings);
  // Every action clears the failed start, so its message is the latest.
  const failedStart: AuthUiError | null = providerStart.error
    ? { message: providerStart.error, scope: 'form', connectionId: providerStart.connectionId }
    : null;
  const shownError = company.startable(failedStart ?? startError ?? (isError ? error : null));
  useReloadWhenRequestIsOver(shownError?.startAgain === true);

  const shown = ending === 'none' && emailCodeScreen === null && !isStartingFromAddress;
  // Settings may still be loading: the link shows once they say sign-up is open.
  const signUpLink =
    appSettings && !isOnly && signUpPath !== null && !isSignUpClosed(appSettings)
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
        const values = credentialsFromIdentity(identity, password);
        if (!beginExplicit(values)) return SIGN_IN_IN_PROGRESS;
        const outcome = await handlePassword(values, AGENT_TOOL_OPTIONS);
        if (outcome === 'company-login') return { text: AGENT_TOOL_TEXT.companyOpening };
        return signInAnswer(outcome, company.startable(readError()));
      },
      startPasswordless: async ({ identity }) => {
        const values = credentialsFromIdentity(identity);
        if (!beginExplicit(values)) return SIGN_IN_IN_PROGRESS;
        const stopped = companyLoginAnswer(await askFirst(companyOfferBeforeCodeMessage));
        if (stopped) return stopped;
        const start = await startPasswordless(passwordlessPayloadFrom(values), values.method, AGENT_TOOL_OPTIONS);
        return passwordlessStartAnswer(identity.value, start, company.startable(readError()));
      },
      completePasswordless: async ({ challengeId, code }) => {
        if (!beginExplicit()) return SIGN_IN_IN_PROGRESS;
        const response = await passwordlessComplete.fetch(
          { challenge_id: challengeId, challenge_type: 'otp', otp: code },
          AGENT_TOOL_OPTIONS,
        );
        if (!response) return { text: passwordlessComplete.readError() || AGENT_TOOL_TEXT.failed, isError: true };
        const outcome = passflow.isTwoFactorVerificationRequired() ? 'two-factor-required' : 'signed-in';
        void completeSignIn(response.redirect_url);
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

  // After a refusal it would offer the refused account again.
  useGooglePageOpen(google, shown && !isOnly && !refusal, handleGoogleResult);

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

  if (emailCodeScreen) {
    return <LoginScreen chrome={{ ...chrome, ...emailCodeScreen.chrome }} state={emailCodeScreen.state} antiBot={antiBot} />;
  }

  if (isStartingFromAddress) {
    return (
      <LoginScreen
        chrome={chrome}
        state={{ kind: 'status', tone: 'working', message: 'Opening the sign-in…', testId: 'sso-starting' }}
        antiBot={antiBot}
      />
    );
  }

  const onConnection = (id: string) => {
    if (beginExplicit()) startConnection(id);
  };

  if (isOnly) {
    return (
      <LoginScreen
        chrome={chrome}
        state={
          connections.length > 0
            ? {
                kind: 'sso',
                connections,
                pendingId: providerStart.pendingId,
                error: shownError?.message,
                onStart: onConnection,
              }
            : { kind: 'status', tone: 'error', message: setupErrorMessage, testId: 'sign-in-setup' }
        }
        antiBot={antiBot}
      />
    );
  }

  const hasNoMethod =
    connections.length === 0 &&
    loginMethods.identities.length === 0 &&
    !loginMethods.passkey &&
    loginMethods.providers.length === 0;
  if (hasSso && hasNoMethod) {
    return (
      <LoginScreen
        chrome={chrome}
        state={{
          kind: 'status',
          tone: 'info',
          infoIcon: 'info',
          message: companyLoginAddressMessage,
          error: shownError?.message,
          testId: 'sign-in-company-address',
        }}
        antiBot={antiBot}
      />
    );
  }

  const companyConnectionId = (failedStart ? undefined : company.offer?.connectionId) ?? shownError?.connectionId;
  // A required login opens with no button of its own: the button that was pressed shows the spinner.
  const isOpeningRequired =
    providerStart.pendingId !== undefined &&
    !companyConnectionId &&
    !connections.some(({ id }) => id === providerStart.pendingId);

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
        busy: isLoading || company.isAsking || isOpeningRequired,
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
        ...(accountRecoveryPath !== null &&
          recoveryMethodsOf(appSettings).length > 0 && {
            recovery: { to: accountRecoveryPath, search: withoutRedirectErrors(searchSource.read()) },
          }),
        ...(signUpLink && { footer: { prompt: "Don't have an account?", label: 'Sign Up', ...signUpLink } }),
        onPassword: (values) => {
          if (beginExplicit(values)) void handlePassword(values);
        },
        ...(hasSso && {
          onEmail: (values: LoginCredentialsValues) => {
            if (beginExplicit(values)) void askFirst(companyOfferMessage);
          },
        }),
        onPasswordless: (values) => {
          if (beginExplicit(values)) void handlePasswordless(values);
        },
        onPasskey: () => {
          if (beginExplicit()) void handlePasskey();
        },
        ...(canSignInWithSecurityKey(appSettings, authMethods.passkey) && {
          onSecurityKey: (values: LoginCredentialsValues) => {
            if (beginExplicit(values)) void handleSecurityKey(values);
          },
        }),
        onProvider: (provider) => {
          if (beginExplicit()) providerStart.start(() => handleProvider(provider));
        },
        connections,
        pendingConnectionId: providerStart.pendingId,
        onConnection,
        // The message and the button stay while the login opens.
        companyLogin: companyConnectionId
          ? {
              connectionId: companyConnectionId,
              note: company.offer?.note,
              onStart: (id) => startConnection(id, typedEmail.current),
            }
          : undefined,
        onReset: () => {
          company.clearOffer();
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
