import {
  type AppSettings,
  type PassflowAuthOptions,
  type PassflowPasskeyRegisterStartPayload,
  type PassflowPasswordlessResponse,
  type PassflowPasswordlessSignInPayload,
  type PassflowSecurityKeyRegisterStartPayload,
  type PassflowSignUpPayload,
  type PassflowUserPayload,
  Providers,
} from '@passflow/core';
import { phone } from 'phone';
import queryString from 'query-string';
import type { FC } from 'react';
import { useContext, useMemo, useRef, useState } from 'react';
import { ErrorComponent } from '@/components/error';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { hasFollowedOIDCRedirect } from '@/components/provider/passflow-provider';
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
  useSignInEnding,
  useSignUp,
} from '@/hooks';
import { useAuthAgentTools } from '@/hooks/use-auth-agent-tools';
import { useCompanyLogin } from '@/hooks/use-company-login';
import { useReloadWhenRequestIsOver } from '@/hooks/use-reload-when-request-is-over';
import { useSsoStart } from '@/hooks/use-sso-start';
import type { AuthUiError, DefaultMethod, FederatedLanding } from '@/types';
import {
  type AuthMethods,
  authRedirectErrorFrom,
  canSignInWithSecurityKey,
  emailRegex,
  getAuthMethods,
  getInvitationAuthChrome,
  getPasswordlessData,
  getSignUpStrategies,
  getUrlErrors,
  isSignUpClosed,
  leaveSearch,
  routeToSecondFactor,
  securityKeyIdentifierFrom,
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
  passwordPolicyAnswer,
  signInAnswer,
} from '@/utils/agent-tools';
import { companyAskErrors, companyOfferBeforeCodeMessage } from '@/utils/auth-error';
import { withLoginGateText } from '@/utils/login-gate-text';
import { logoAlt } from '@/utils/logo-alt';
import { type RedirectUrlProps, redirectUrlOf } from '@/utils/redirect-url';
import { withSignInWhenSsoOnly } from '../sso-only';

const ACTION_IN_PROGRESS = { text: AGENT_TOOL_TEXT.signInInProgress, isError: true };

/** `@passflow/core` does not type this setting yet. An older server leaves it out: no email is needed. */
type SignUpSettings = AppSettings & { registration_requires_proven_email?: boolean };

const getSignUpMethodConfig = (authMethods: AuthMethods): LoginMethodConfig => {
  const identities: LoginMethodConfig['identities'] = [];

  if (authMethods.hasEmailMethods || authMethods.hasUsernameMethods) {
    const label =
      authMethods.hasEmailMethods && authMethods.hasUsernameMethods
        ? 'Email or username'
        : authMethods.hasUsernameMethods
          ? 'Username'
          : 'Email';
    identities.push({
      id: 'email_or_username',
      label,
      selectLabel: authMethods.hasUsernameMethods && !authMethods.hasEmailMethods ? 'Use username' : 'Use email',
      requiredMessage: `${label} is required`,
      format: authMethods.hasEmailMethods && !authMethods.hasUsernameMethods ? 'email' : undefined,
      password: authMethods.internal.email.password || authMethods.internal.username.password,
      passwordlessLabel: getPasswordlessData(authMethods, 'email_or_username')?.label,
    });
  }

  if (authMethods.hasPhoneMethods) {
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

export type TSignUp = RedirectUrlProps & {
  relyingPartyId?: string;
  federatedDisplayMode?: 'modal' | 'redirect';
  federatedLanding?: FederatedLanding;
  signInPath?: string;
  verifyOTPPath?: string;
  verifyMagicLinkPath?: string;
  twoFactorVerifyPath?: string;
};

const SignUpFormScreen: FC<TSignUp> = ({
  relyingPartyId = window.location.hostname,
  federatedLanding,
  signInPath = routes.signin.path,
  verifyOTPPath = routes.verify_otp.path,
  verifyMagicLinkPath = routes.verify_magic_link.path,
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
  const { federatedWithRedirect, ssoWithRedirect } = useProvider(redirectUrl, createTenantForNewUser, federatedLanding);

  if (isErrorApp) throw new Error(errorApp);

  const authMethods = useMemo(() => getAuthMethods(getSignUpStrategies(appSettings)), [appSettings]);
  const loginMethods = useMemo(() => getSignUpMethodConfig(authMethods), [authMethods]);
  const { error: errorUrl, message: messageUrl } = getUrlErrors();

  // On a page that judges the hosted session the error shows on the form instead.
  if (errorUrl && !judgesSession) {
    console.error('[passflow] sign-up redirect returned an error', { error: errorUrl, message: messageUrl });
    throw new Error(authRedirectErrorFrom(errorUrl));
  }

  const { get } = useUrlParams({ invite_token: '' });
  const inviteToken = get('invite_token');
  const invitationChrome = getInvitationAuthChrome(inviteToken, 'sign-up');
  const signUpSettings: SignUpSettings | null | undefined = appSettings;
  // An emailed invitation already proves the address, but the page cannot see whether the invitation was emailed. So an
  // invited person may leave the field empty, and the server decides.
  const passkeyEmail = inviteToken ? 'optional' : 'required';
  const { fetch, isError, error, readError, reset, isLoading, emailCode } = useSignUp();
  const passwordlessComplete = usePasswordlessComplete();
  // Sign-up offers the picker on a click only, never when the page opens.
  const google = useGoogleNative(redirectUrl, createTenantForNewUser, federatedLanding);
  // The start of a social button or a company login: one that core could not make shows its message on the form.
  const providerStart = useSsoStart((id, loginHint) =>
    ssoWithRedirect(id, { inviteToken: inviteToken ?? undefined, loginHint }),
  );
  const startConnection = (id: string, loginHint?: string) => {
    if (hasInvalidTarget) showStartFromApp();
    else providerStart.startSso(id, loginHint);
  };
  const company = useCompanyLogin({ appSettings, open: startConnection });
  // The email address of the last action, for the company login beside its error.
  const typedEmail = useRef<string | undefined>(undefined);
  // Google's own error, or at first the one the redirect to this page came back with.
  const [startError, setStartError] = useState<AuthUiError | null>(() =>
    errorUrl ? { message: authRedirectErrorFrom(errorUrl, Boolean(hosted?.invitationReturn.current)), scope: 'form' } : null,
  );

  /** Starts every explicit sign-up action, from the screen or an agent tool. `false`: a sign-in is in progress. */
  const beginExplicit = (values?: LoginCredentialsValues): boolean => {
    if (google.isPending()) return false;
    google.cancelAuto();
    setStartError(null);
    providerStart.clear();
    company.clearOffer();
    typedEmail.current = values && emailRegex.test(values.emailOrUsername) ? values.emailOrUsername : undefined;
    return true;
  };

  // The server can answer a sign-up with a 2FA token in place of tokens, as it
  // does a sign-in, so the 2FA screen comes before any success redirect.
  // `requested` is the server's own target when the answer names one, as a passwordless completion does.
  const completeRegistration = async ({
    oidcMayOwnRedirect = false,
    requested = redirectUrl,
  }: {
    oidcMayOwnRedirect?: boolean;
    requested?: string;
  } = {}) => {
    if (routeToSecondFactor(passflow, navigate, twoFactorVerifyPath ?? routes.two_factor_verify.path, searchSource.read()))
      return;
    if (oidcMayOwnRedirect && hasFollowedOIDCRedirect()) return;
    await finishSignIn(requested, appSettings?.defaults?.redirect);
  };

  // Resolves as soon as the outcome is known: the completion it starts may leave the page, and an agent tool still
  // needs its answer.
  const submitPassword = async (userPayload: PassflowUserPayload, options?: PassflowAuthOptions) => {
    const payload = {
      user: userPayload,
      create_tenant: createTenantForNewUser,
      ...(inviteToken ? { invite_token: inviteToken } : {}),
    } as PassflowSignUpPayload;

    const status = await fetch(payload, 'password', options);
    if (status) void completeRegistration({ oidcMayOwnRedirect: true });
    return status;
  };

  const submitPasskey = async (values: LoginCredentialsValues) => {
    const email = values.emailOrUsername;
    const payload = {
      ...(emailRegex.test(email) ? { email } : {}),
      relying_party_id: relyingPartyId,
      create_tenant: createTenantForNewUser,
      redirect_url: redirectUrl ?? '',
      ...(inviteToken ? { invite_token: inviteToken } : {}),
      scopes,
    } as PassflowPasskeyRegisterStartPayload;

    if (await fetch(payload, 'passkey')) await completeRegistration({ oidcMayOwnRedirect: true });
  };

  const submitSecurityKey = async (values: LoginCredentialsValues) => {
    const identifier = securityKeyIdentifierFrom(values, authMethods.hasUsernameMethods);
    if (!identifier) return;
    const payload = {
      ...identifier,
      relying_party_id: relyingPartyId,
      create_tenant: createTenantForNewUser,
      redirect_url: redirectUrl ?? '',
      ...(inviteToken ? { invite_token: inviteToken } : {}),
      scopes,
    } as PassflowSecurityKeyRegisterStartPayload;

    if (await fetch(payload, 'security-key')) await completeRegistration({ oidcMayOwnRedirect: true });
  };

  const startPasswordless = async (
    userPayload: Partial<PassflowPasswordlessSignInPayload>,
    method: DefaultMethod | null,
    options?: PassflowAuthOptions,
  ) => {
    const challengeType = getPasswordlessData(authMethods, method)?.challengeType;
    const payload = {
      ...userPayload,
      challenge_type: challengeType,
      create_tenant: createTenantForNewUser,
      ...(redirectUrl ? { redirect_url: redirectUrl } : {}),
      ...(inviteToken ? { invite_token: inviteToken } : {}),
    } as PassflowPasswordlessSignInPayload;

    return { payload, challengeType, response: await fetch(payload, 'passwordless', options) };
  };

  const submitPasswordless = async (userPayload: Partial<PassflowPasswordlessSignInPayload>, method: DefaultMethod | null) => {
    const { payload, challengeType, response } = await startPasswordless(userPayload, method);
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
    const user = {
      ...(isEmail ? { email: values.emailOrUsername } : {}),
      ...(isUsername ? { username: values.emailOrUsername } : {}),
      ...(validatedPhone.isValid ? { phone_number: validatedPhone.phoneNumber } : {}),
      password: values.password,
      scopes,
    } as PassflowUserPayload;

    return submitPassword(user, options);
  };

  const passwordlessPayloadFrom = (values: LoginCredentialsValues) => {
    const email = values.emailOrUsername;
    const validatedPhone = phone(values.phone);
    return {
      ...(emailRegex.test(email) ? { email } : {}),
      ...(validatedPhone.isValid ? { phone: validatedPhone.phoneNumber } : {}),
      scopes,
    } as Partial<PassflowPasswordlessSignInPayload>;
  };

  /** Asks before a code or a link is sent: that request does not always say that a company login is needed. */
  const askFirst = async () => {
    // The offer replaces the error of an earlier try.
    reset();
    const asked = await company.ask(typedEmail.current, companyOfferBeforeCodeMessage);
    if (asked === 'invalid-email' || asked === 'unavailable') setStartError(companyAskErrors[asked]);
    return asked;
  };

  const handlePasswordless = async (values: LoginCredentialsValues) => {
    if ((await askFirst()) !== 'none') return;
    await submitPasswordless(passwordlessPayloadFrom(values), values.method);
  };

  const handleGoogleResult = (result: GoogleNativeResult) => {
    switch (result.status) {
      case 'signed-in':
      case 'two-factor-required':
        void completeRegistration({ oidcMayOwnRedirect: true });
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

  // The emailed code answers like a sign-up: the same 2FA, OIDC and redirect path follows.
  const verifyEmailCode = async (code: string) => {
    if (await emailCode.verify(code)) await completeRegistration({ oidcMayOwnRedirect: true });
  };

  const resendEmailCode = async () => {
    if (await emailCode.resend()) await completeRegistration({ oidcMayOwnRedirect: true });
  };

  const antiBot = useAntiBot(appSettings);
  // Every action clears the failed start, so its message is the latest.
  const failedStart: AuthUiError | null = providerStart.error
    ? { message: providerStart.error, scope: 'form', connectionId: providerStart.connectionId }
    : null;
  const startMessage = startError && withLoginGateText(startError.message, appSettings);
  const shownStart = startError && startMessage ? { ...startError, message: startMessage } : null;
  const shownError = company.startable(failedStart ?? shownStart ?? (isError ? error : null));
  const companyConnectionId = (failedStart ? undefined : company.offer?.connectionId) ?? shownError?.connectionId;
  useReloadWhenRequestIsOver(shownError?.startAgain === true);

  const signInLink = {
    to: signInPath ?? routes.signin.path,
    // On a page that judges the hosted session the link asks for the form: an older live session must not finish there.
    search: judgesSession ? leaveSearch(searchSource.read()) : withoutRedirectErrors(searchSource.read()),
  };

  // An agent runs the same handlers as the screen. A passwordless start stays on this page, so the code can be
  // completed through the tools registered here. Disabled controls do not stop a tool, so each action checks first.
  useAuthAgentTools({
    flow: 'sign-up',
    appSettings,
    authMethods,
    actions: {
      password: async ({ identity, password }) => {
        const values = credentialsFromIdentity(identity, password);
        if (!beginExplicit(values)) return ACTION_IN_PROGRESS;
        // The screen checks the password rules before it sends; so does the tool.
        const refusal = passwordPolicyAnswer(passwordPolicy, password);
        if (refusal) return refusal;
        return signInAnswer(await handlePassword(values, AGENT_TOOL_OPTIONS), company.startable(readError()));
      },
      startPasswordless: async ({ identity }) => {
        const values = credentialsFromIdentity(identity);
        if (!beginExplicit(values)) return ACTION_IN_PROGRESS;
        const stopped = companyLoginAnswer(await askFirst());
        if (stopped) return stopped;
        const start = await startPasswordless(passwordlessPayloadFrom(values), values.method, AGENT_TOOL_OPTIONS);
        return passwordlessStartAnswer(identity.value, start, company.startable(readError()));
      },
      completePasswordless: async ({ challengeId, code }) => {
        if (!beginExplicit()) return ACTION_IN_PROGRESS;
        const response = await passwordlessComplete.fetch(
          { challenge_id: challengeId, challenge_type: 'otp', otp: code },
          AGENT_TOOL_OPTIONS,
        );
        if (!response) return { text: passwordlessComplete.readError() || AGENT_TOOL_TEXT.failed, isError: true };
        const outcome = passflow.isTwoFactorVerificationRequired() ? 'two-factor-required' : 'signed-in';
        void completeRegistration({ oidcMayOwnRedirect: true, requested: response.redirect_url });
        return signInAnswer(outcome, null);
      },
      startSocial: async ({ provider }) => {
        if (!beginExplicit()) return ACTION_IN_PROGRESS;
        handleProvider(provider, AGENT_TOOL_OPTIONS);
        return { text: AGENT_TOOL_TEXT.social(provider) };
      },
      openOtherForm: () => {
        if (ending !== 'none' || emailCode.step.kind !== 'none' || isLoading || !beginExplicit()) return ACTION_IN_PROGRESS;
        navigate(signInLink);
        return { text: AGENT_TOOL_TEXT.otherForm('sign-in') };
      },
    },
  });

  // The application name set in the admin panel's Login Appearance.
  const appName = loginAppTheme?.application_name?.trim();
  const chrome: LoginScreenChrome = {
    title: invitationChrome?.title ?? 'Create your account',
    subtitle: invitationChrome?.subtitle ?? (appName ? `For ${appName}` : undefined),
    variant: 'sign-in',
    customCss: currentStyles?.custom_css,
    customLogo: currentStyles?.logo_url,
    customLogoAlt: logoAlt(loginAppTheme?.application_name),
    removeBranding: loginAppTheme?.remove_passflow_logo,
  };

  if (ending !== 'none') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  if (isSignUpClosed(appSettings))
    return (
      <LoginScreen
        chrome={{ ...chrome, title: 'Registration not available', subtitle: undefined }}
        antiBot={antiBot}
        state={{
          kind: 'status',
          tone: 'info',
          infoIcon: 'info',
          message: appName ? `${appName} is not accepting new registrations.` : 'New registrations are not accepted here.',
          testId: 'sign-up-closed',
          link: {
            prompt: 'Already have an account?',
            label: 'Sign In',
            ...signInLink,
          },
        }}
      />
    );

  const { step } = emailCode;

  if (step.kind !== 'none') {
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
            secondaryAction: { label: 'Use a different email', onClick: emailCode.cancel },
            onSubmit: (code) => void verifyEmailCode(code),
          }
        : {
            kind: 'status',
            tone: 'info',
            message: step.message,
            primaryAction: { label: 'Back to sign up', onClick: emailCode.cancel },
          };

    return (
      <LoginScreen
        chrome={{
          ...chrome,
          title: 'Check your email',
          subtitle:
            step.kind === 'code' ? 'Enter the code to finish creating your account' : 'Follow the link to finish signing up',
        }}
        state={stepState}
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
        credentialPurpose: 'sign-up',
        forcePasskey: Boolean(appSettings?.force_passwordless_login && authMethods.passkey),
        allowPasskeyToggle: true,
        // A required login opens with no button of its own: the button that was pressed shows the spinner.
        busy: isLoading || company.isAsking || (providerStart.pendingId !== undefined && !companyConnectionId),
        pendingConnectionId: providerStart.pendingId,
        pendingProvider: google.pending ? Providers.google : undefined,
        primaryLabel: isLoading ? 'Creating account…' : 'Sign Up',
        busyLabel: 'Creating account…',
        passwordlessLabelPrefix: 'Sign Up with',
        passkeyLabel: 'Sign Up with a Passkey',
        securityKeyLabel: 'Sign Up with a Security Key',
        error: shownError,
        footer: {
          prompt: 'Already have an account?',
          label: 'Sign In',
          ...signInLink,
        },
        onPassword: (values) => {
          if (beginExplicit(values)) void handlePassword(values);
        },
        onPasswordless: (values) => {
          if (beginExplicit(values)) void handlePasswordless(values);
        },
        passkeyEmail: signUpSettings?.registration_requires_proven_email ? passkeyEmail : undefined,
        onPasskey: (values) => {
          if (beginExplicit(values)) void submitPasskey(values);
        },
        ...(canSignInWithSecurityKey(appSettings, authMethods.passkey) && {
          onSecurityKey: (values: LoginCredentialsValues) => {
            if (beginExplicit(values)) void submitSecurityKey(values);
          },
        }),
        onProvider: (provider) => {
          if (beginExplicit()) providerStart.start(() => handleProvider(provider));
        },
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

const SignUpScreen = withSignInWhenSsoOnly(SignUpFormScreen);

export const SignUpForm = withHydration(SignUpScreen);

export const SignUp = withError(SignUpScreen, ErrorComponent);
