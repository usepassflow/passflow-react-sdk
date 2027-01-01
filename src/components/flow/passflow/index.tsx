import { COMPANY_LOGIN_REQUIRED_ERROR_ID } from '@passflow/core';
import { type FC, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { PushApprovalFlow } from '@/components/flow/push-approval';
import { TwoFactorSetupFlow } from '@/components/flow/two-factor-setup';
import { TwoFactorSetupMagicLinkFlow } from '@/components/flow/two-factor-setup-magic-link';
import { TwoFactorVerifyFlow } from '@/components/flow/two-factor-verify';
import {
  ForgotPassword,
  ForgotPasswordSuccess,
  InvitationJoin,
  ResetPassword,
  SignIn,
  SignUp,
  VerifyChallengeMagicLink,
  VerifyChallengeOTP,
} from '@/components/form';
import {
  defaultNavigate,
  FlowExitContext,
  type HostedFlow,
  HostedFlowContext,
  type HostedPage,
  type InAppAddress,
  InAppAddressContext,
  NavigationContext,
  PassflowContext,
  SearchContext,
  type SearchSource,
} from '@/context';
import '@/styles/index.css';
import { ErrorComponent } from '@/components/error';
import { FlowAccountRecovery } from '@/components/form/account-recovery/account-recovery';
import { LandingFailedScreen, SessionErrorScreen, SessionLoadingScreen } from '@/components/form/hosted-session';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { SsoLogin } from '@/components/form/sso-login';
import { withError } from '@/hocs';
import { useNavigation, usePassflow, useSignInEnding } from '@/hooks';
import { useFormOnReload } from '@/hooks/use-form-on-reload';
import { useIsomorphicLayoutEffect } from '@/hooks/use-isomorphic-layout-effect';
import { useLeaveStep } from '@/hooks/use-leave-step';
import type { FederatedLanding } from '@/types';
import {
  authRedirectErrorFrom,
  getUrlErrors,
  type HostedEntry,
  hostedEntry,
  inAppPath,
  isSameOriginPath,
  judgeTarget,
  passwordlessSignInFailedMessage,
} from '@/utils';
import { cleanPageAddress, flowAddress, signInAddress } from '@/utils/flow-exit';
import { ssoOpenUrl } from '@/utils/hosted-target';
import { plainReturnEnd } from '@/utils/invitation-return';
import { type RedirectUrlProps, redirectUrlOf } from '@/utils/redirect-url';
import { hostedLink, isPasskeyForHostedFormOnly, linkAddress, serverScreensOf } from '@/utils/server-screens';
import { isEmailedLink, readParentChallengeIdFromURL } from '@/utils/url-params';
import { isValidUrl } from '@/utils/validate-url';
import { flowOf, matchAddress, type ResolvedScreens } from '../../provider/resolve-screens';
import type { PassflowScreenProps } from '../../provider/screens';
import {
  createBrowserHistory,
  createHashHistory,
  createMemoryHistory,
  detectPrefix,
  FLOW_SCREENS,
  type FlowHistory,
  type FlowLocation,
  type FlowMatch,
  type FlowNavigate,
  type FlowScreen,
  HOSTED_ROUTES,
  isUnderPrefix,
  matchScreen,
  navigateTarget,
  normalizePrefix,
  screenPath,
  ssoPathOf,
  withQuestionMark,
} from './flow-router';

export type { FlowLocation as PassflowFlowLocation, FlowNavigate as PassflowFlowNavigate } from './flow-router';

type PassflowBaseProps = RedirectUrlProps & {
  federatedDisplayMode?: 'modal' | 'redirect';
  /**
   * Where a federated redirect comes back. `app` (the default) keeps today's redirect URL. `login-page`, for a hosted
   * login page on a PKCE app, comes back to this page, which exchanges the code and forwards the tokens to
   * `redirectUrl`, else the app's default redirect.
   */
  federatedLanding?: FederatedLanding;
  error?: string;
  relyingPartyId?: string;
  /**
   * Where the flow is mounted, such as `/auth`: its screens are then `/auth/signin`,
   * `/auth/signup`, and so on. Leave it out and the flow works it out from the first
   * URL it sees (`/auth/signin` or `/auth` → `/auth`; `/` → none).
   */
  pathPrefix?: string;
  /**
   * The history the flow keeps when the app does not pass `location`. `browser`
   * (the default) uses the address bar, on its own or inside the app's router;
   * `hash` keeps the flow's path after `#`; `memory` leaves the URL alone.
   */
  routerType?: 'browser' | 'hash' | 'memory';
  /** @deprecated Never had an effect. Use `pathPrefix`. */
  basename?: string;
};

export type PassflowProps = PassflowBaseProps &
  (
    | {
        location?: undefined;
        navigate?: undefined;
      }
    | {
        /**
         * Full control: the app's router owns the location. Pass its current
         * `{ pathname, search }` and a `navigate` that moves it; `routerType` is then
         * not used. A move to an address with a fragment also carries `hash`. Not needed for an app router in browser mode, which the default
         * already follows.
         */
        location: FlowLocation;
        navigate: FlowNavigate;
      }
  );

/** `screens`: the provider's list. Without it the flow serves all of our screens at their default addresses. */
type ScreensFlowProps = PassflowProps & { screens?: ResolvedScreens };

type RouterKind = NonNullable<PassflowBaseProps['routerType']>;

const createHistory = (routerType: RouterKind): FlowHistory => {
  if (routerType === 'hash') return createHashHistory();
  if (routerType === 'memory') return createMemoryHistory();
  return createBrowserHistory();
};

const noLocation = () => null;

/**
 * The location the flow renders and how it moves: its own history, or the app's when it passes both. Null on the
 * server and during hydration of a browser or hash history: the server has no URL, so it renders no screen, and the
 * screen appears in the render right after hydration.
 */
const useFlowLocation = (
  routerType: RouterKind,
  controlledLocation: FlowLocation | undefined,
  controlledNavigate: FlowNavigate | undefined,
): { location: FlowLocation | null; navigate: FlowNavigate; backToForm?: FlowHistory['backToForm'] } => {
  const history = useMemo(() => createHistory(routerType), [routerType]);
  const ownLocation = useSyncExternalStore(
    history.subscribe,
    history.read,
    routerType === 'memory' ? history.read : noLocation,
  );
  if (controlledLocation && controlledNavigate) {
    return {
      location: { pathname: controlledLocation.pathname, search: withQuestionMark(controlledLocation.search ?? '') },
      navigate: controlledNavigate,
    };
  }
  return { location: ownLocation, navigate: history.navigate, backToForm: history.backToForm };
};

/** What a route shows in place of its own screen. Always `form`, its own, on a page that does not judge the hosted session. */
const entryOf = (
  screen: FlowScreen | undefined,
  search: string,
  hosted: HostedPage | undefined,
  flow: HostedFlow | undefined,
  asksSignIn: boolean,
): HostedEntry => {
  if (!hosted?.pageSession || !flow) return 'form';
  const params = new URLSearchParams(search);
  const hasUrlError = Boolean(params.get('error'));
  // A live session does not affect sign-up, only a target it could not end at.
  if (screen === 'signup') return !hasUrlError && flow.target.kind === 'invalid' ? 'start-from-app' : 'form';
  if (screen !== 'signin' && screen !== 'sso_login') return 'form';
  return hostedEntry({
    hasUrlError,
    landing: hosted.landing.kind,
    target: flow.target.kind,
    promptLogin: asksSignIn || params.get('prompt') === 'login',
    session: hosted.pageSession.status,
    hasInviteToken: screen === 'signin' && Boolean(params.get('invite_token')),
  });
};

/** Ends the visit of a person who was signed in already, or whose landing finished here. */
const FinishSignIn: FC = () => {
  const { ending, retry, finishSignIn } = useSignInEnding();
  const hosted = useContext(PassflowContext)?.hosted;
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    // Unless a landing just finished here, the server accepted no request for this session on this page. With PKCE off a
    // redirect sign-in returns without a landing.
    if (hosted && hosted.landing.kind !== 'signed-in') {
      hosted.issuedAddress.current = plainReturnEnd(hosted.invitationReturn.current, hosted.pageSession);
      hosted.invitationReturn.current = undefined;
    }
    void finishSignIn();
  }, []);
  return <SignInEndingScreen ending={ending === 'none' ? 'checking' : ending} onRetry={retry} />;
};

/** The sign-in route of the hosted login page when it shows no form. */
const HostedEntryScreen: FC<{ entry: Exclude<HostedEntry, 'form'>; signInPath: string }> = ({ entry, signInPath }) => {
  const hosted = useContext(PassflowContext)?.hosted;
  const leaveStep = useLeaveStep(signInPath);
  const retry = () => hosted?.retry();
  useFormOnReload(entry === 'landing-failed');

  switch (entry) {
    case 'pending':
      return <SignInEndingScreen ending='checking' onRetry={retry} />;
    case 'landing-failed':
      return <LandingFailedScreen onSignInAgain={() => leaveStep()} />;
    case 'start-from-app':
      return <SignInEndingScreen ending='start-from-app' onRetry={retry} />;
    case 'session-error': {
      const session = hosted?.pageSession;
      return (
        <SessionErrorScreen
          error={session?.status === 'error' ? session.error : undefined}
          onRetry={retry}
          onSignInAgain={() => leaveStep()}
        />
      );
    }
    case 'finish':
      return <FinishSignIn />;
    // An invitation waits only for the move to its own route.
    case 'invitation':
    case 'loading':
      return <SessionLoadingScreen />;
  }
};

/** What a screen shows comes in one of these params. A mail client may have escaped the `&` in front, so `;` counts too. */
const NEEDED_PARAMS: Partial<Record<FlowScreen, RegExp>> = {
  verify_otp: /[?&;](challenge_id|otp)=[^&]/,
  verify_magic_link: /[?&;](challenge_id|email|phone)=[^&]/,
  forgot_password_success: /[?&;](email|phone|username)=[^&]/,
  reset_password: /[?&;]token=[^&]/,
  invitation: /[?&;]invite_token=[^&]/,
};

type PassflowRoutesProps = Required<Pick<PassflowBaseProps, 'federatedDisplayMode' | 'federatedLanding' | 'relyingPartyId'>> &
  Pick<PassflowBaseProps, 'redirectUrl' | 'pathPrefix'> & {
    screens?: ResolvedScreens;
    location: FlowLocation;
    navigate: FlowNavigate;
    backToForm?: FlowHistory['backToForm'];
    /** The flow keeps its own hash or memory history, so it cannot open a page's address. */
    keepsOwnHistory: boolean;
  };

/** Null: that flow is disabled or has no page, and no screen links to it. */
type FlowPaths = Record<Exclude<FlowScreen, 'signup' | 'forgot_password' | 'account_recovery' | 'sso_login'>, string> &
  Record<'signup' | 'forgot_password' | 'account_recovery', string | null>;

/** Where the visible links between the sign-in, the sign-up, the forgotten password and the account recovery lead. */
type FlowLinks = Pick<FlowPaths, 'signin' | 'signup' | 'forgot_password' | 'account_recovery'>;

const PassflowRoutes: FC<PassflowRoutesProps> = ({
  screens,
  redirectUrl,
  federatedDisplayMode,
  federatedLanding,
  relyingPartyId,
  pathPrefix,
  location,
  navigate,
  backToForm,
  keepsOwnHistory,
}) => {
  // Fixed from the first URL unless the app names it.
  const [detectedPrefix] = useState(() => detectPrefix(location.pathname));
  const prefix = pathPrefix === undefined ? detectedPrefix : normalizePrefix(pathPrefix);

  const defaultPaths = useMemo(
    () =>
      Object.fromEntries(FLOW_SCREENS.map((screen) => [screen, screenPath(screen, prefix)])) as Record<
        (typeof FLOW_SCREENS)[number],
        string
      >,
    [prefix],
  );
  // On a visit that belongs to a company's login page, that page is the sign-in page: every way out of a step leads there.
  const context = useContext(PassflowContext);
  const hosted = context?.hosted;
  const [ssoPath] = useState(() => (hosted?.pageSession && !screens ? ssoPathOf(location, prefix) : undefined));
  const linkTo = (flow: 'signUp' | 'forgotPassword' | 'accountRecovery') => {
    const target = screens?.flows[flow];
    return target && (target.kind === 'screen' || target.kind === 'redirect') ? target.path : null;
  };
  const listedPaths: FlowPaths = screens
    ? {
        ...defaultPaths,
        ...screens.routes,
        signup: linkTo('signUp'),
        forgot_password: linkTo('forgotPassword'),
        account_recovery: linkTo('accountRecovery'),
      }
    : defaultPaths;
  const paths: FlowPaths = ssoPath ? { ...listedPaths, signin: ssoPath } : listedPaths;

  // The forms navigate through the provider. Registered once, reading the latest
  // `navigate` through a ref: an app's inline `navigate` prop changes every render.
  // A layout effect, so it is there before a screen's first effect navigates; an app
  // that registers its own in an effect above the flow still comes later and wins.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // The app's own router cannot be asked to go back, so the flow remembers the form that opened the code screen.
  const locationRef = useRef(location);
  locationRef.current = location;
  const formRef = useRef<FlowLocation | null>(null);
  const { setNavigate } = useContext(NavigationContext);
  useIsomorphicLayoutEffect(() => {
    setNavigate((options) => {
      if (isValidUrl(options.to)) {
        window.location.assign(linkAddress(options.to, options.search));
        return;
      }
      if (options.isPageAddress && keepsOwnHistory) {
        defaultNavigate(options);
        return;
      }
      const { replace = false, fromForm, backToForm: goesBack } = options;
      if (goesBack && backToForm?.()) return;
      if (goesBack && !backToForm && formRef.current) {
        navigateRef.current(formRef.current, { replace: true });
        return;
      }
      if (fromForm) formRef.current = locationRef.current;
      navigateRef.current(navigateTarget(options), { replace, ...(fromForm && { fromForm }) });
    });
  }, [setNavigate, backToForm, keepsOwnHistory]);

  // A landing that owes its second factor goes to this flow's own (prefixed)
  // 2FA route; PassflowProvider does the navigation.
  const { setTwoFactorVerifyPath, setSignInPath } = useNavigation();
  useEffect(() => {
    setTwoFactorVerifyPath?.(paths.two_factor_verify);
    return () => setTwoFactorVerifyPath?.(null);
  }, [setTwoFactorVerifyPath, paths.two_factor_verify]);
  useEffect(() => {
    setSignInPath?.(paths.signin);
    return () => setSignInPath?.(null);
  }, [setSignInPath, paths.signin]);

  // On the hosted login page the page's own target is judged once: nothing inside the page brings another one.
  const placeNow = () => ({ href: window.location.href, mount: prefix, signInPath: paths.signin });
  // The app's screens know nothing of a sign-in that ends on a page of the hosted login itself, with no request open.
  const endsHere = () =>
    !readParentChallengeIdFromURL() &&
    judgeTarget(new URLSearchParams(location.search).get('redirectto'), placeNow()).kind === 'valid';
  // Else the links of the hosted login page open the app's own screens. Every other move there stays on the hosted page.
  const appScreens = hosted && serverScreensOf(context?.state.appSettings);
  const server = appScreens && !endsHere() ? appScreens : undefined;
  const appId = context?.passflow.appId;
  const links: FlowLinks = {
    signin: hostedLink(server, 'signIn', paths.signin, appId) ?? paths.signin,
    signup: hostedLink(server, 'signUp', paths.signup, appId),
    forgot_password: hostedLink(server, 'forgotPassword', paths.forgot_password, appId),
    account_recovery: hostedLink(server, 'accountRecovery', paths.account_recovery, appId),
  };
  const passkeySignInPath = isPasskeyForHostedFormOnly(appScreens, relyingPartyId) ? paths.signin : undefined;
  const [hostedFlow] = useState<HostedFlow | undefined>(() => {
    if (!hosted?.pageSession) return undefined;
    const place = placeNow();
    const params = new URLSearchParams(location.search);
    if (!ssoPath) return { target: judgeTarget(params.get('redirectto') || redirectUrl, place), place };
    // With `signed_in=true` the server says the app has no address to open.
    const hasNoApp = params.get('signed_in') === 'true';
    return {
      target: hasNoApp ? { kind: 'none' } : { kind: 'valid', url: ssoOpenUrl(context?.state.appId ?? '', place) },
      place,
    };
  });
  // A company's page ends the visit by itself only on a finished return. A first visit has no `redirectto` of the page's
  // own, and a return with `user_state` still owes a step, which an older live session must not stand in for.
  const [asksSignIn] = useState(() => {
    const params = new URLSearchParams(location.search);
    if (!ssoPath || params.get('signed_in') === 'true') return false;
    return params.has('user_state') || params.get('redirectto') !== `${window.location.origin}${ssoPath}`;
  });

  const match = screens
    ? matchAddress(location.pathname, screens)
    : matchScreen(location.pathname, prefix, ssoPath ? HOSTED_ROUTES : undefined);
  const entry = entryOf(match?.screen, location.search, hosted, hostedFlow, asksSignIn);
  // A company's page says itself that its landing failed, above the button.
  const showsScreen = entry === 'form' || (entry === 'landing-failed' && match?.screen === 'sso_login');
  // A path inside the flow that names no screen goes to sign-in, keeping its search
  // params. A path outside the flow belongs to the app: the flow renders nothing.
  // So does a screen opened without what its link or form puts in the search: it has nothing to show.
  const isStray = match
    ? NEEDED_PARAMS[match.screen]?.test(location.search) === false
    : !screens && isUnderPrefix(location.pathname, prefix);
  // An emailed link may open the sign-in: the code step reads its query. The links of the hosted page name that step.
  const isLinkOnSignIn = !hosted && match?.screen === 'signin' && isEmailedLink(location.search);
  const leavesFor = isStray ? paths.signin : isLinkOnSignIn ? paths.verify_otp : undefined;
  // Once per location: StrictMode's replay would put back a `?code=` the provider has taken from the address since.
  const leftRef = useRef<FlowLocation | null>(null);
  useEffect(() => {
    if (!leavesFor || leftRef.current === location) return;
    leftRef.current = location;
    navigateRef.current({ pathname: leavesFor, search: location.search }, { replace: true });
  }, [leavesFor, location.search]);
  // The invitation has an address of its own, to come back to.
  const goesToInvitation = entry === 'invitation';
  useEffect(() => {
    if (goesToInvitation) navigateRef.current({ pathname: paths.invitation, search: location.search }, { replace: true });
  }, [goesToInvitation, paths.invitation, location.search]);

  // The forms read and write search params through the flow's location, not the
  // address bar, so memory, hash and app-driven flows carry them too. A write can
  // happen while a form renders (default params), so it moves after the render.
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;
  const searchSource = useMemo<SearchSource>(
    () => ({
      read: () => location.search,
      write: (search, { replace }) =>
        queueMicrotask(() => navigateRef.current({ pathname: pathnameRef.current, search }, { replace })),
    }),
    [location.search],
  );

  if (!match || leavesFor) return null;

  return (
    <HostedFlowContext.Provider value={hostedFlow}>
      <SearchContext.Provider value={searchSource}>
        {showsScreen ? (
          <FlowScreenView
            screens={screens}
            match={match}
            paths={paths}
            links={links}
            passkeySignInPath={passkeySignInPath}
            redirectUrl={redirectUrl}
            federatedDisplayMode={federatedDisplayMode}
            federatedLanding={federatedLanding}
            relyingPartyId={relyingPartyId}
          />
        ) : (
          <HostedEntryScreen entry={entry} signInPath={paths.signin} />
        )}
      </SearchContext.Provider>
    </HostedFlowContext.Provider>
  );
};

type FlowScreenViewProps = Pick<
  PassflowRoutesProps,
  'redirectUrl' | 'federatedDisplayMode' | 'federatedLanding' | 'relyingPartyId'
> & {
  screens?: ResolvedScreens;
  match: FlowMatch;
  paths: FlowPaths;
  links: FlowLinks;
  /** The login form of this page, when the app's own may not accept a passkey made here. */
  passkeySignInPath?: string;
};

/** The screen a matched path names, wired to the flow's other screens. */
const FlowScreenView: FC<FlowScreenViewProps> = ({
  screens,
  match,
  paths,
  links,
  passkeySignInPath,
  redirectUrl,
  federatedDisplayMode,
  federatedLanding,
  relyingPartyId,
}) => {
  const flow = flowOf(match.screen);
  const listed = screens && flow && screens.flows[flow];
  // A screen that only the server's setting names is ours, as below.
  if (listed?.kind === 'screen' && listed.component) {
    const screenProps: PassflowScreenProps = {
      redirectUrl: redirectUrl ?? '/',
      relyingPartyId,
      signInPath: paths.signin,
      signUpPath: paths.signup,
      forgotPasswordPath: paths.forgot_password,
      forgotPasswordSuccessPath: paths.forgot_password_success,
      accountRecoveryPath: paths.account_recovery,
      verifyOTPPath: paths.verify_otp,
      verifyMagicLinkPath: paths.verify_magic_link,
      twoFactorVerifyPath: paths.two_factor_verify,
    };
    return <listed.component {...screenProps} />;
  }
  switch (match.screen) {
    case 'signin':
      return (
        <SignIn
          redirectUrl={redirectUrl}
          relyingPartyId={relyingPartyId}
          federatedDisplayMode={federatedDisplayMode}
          federatedLanding={federatedLanding}
          signUpPath={links.signup}
          forgotPasswordPath={links.forgot_password}
          accountRecoveryPath={links.account_recovery}
          verifyMagicLinkPath={paths.verify_magic_link}
          verifyOTPPath={paths.verify_otp}
          twoFactorVerifyPath={paths.two_factor_verify}
        />
      );
    case 'sso_login':
      return <SsoLogin connectionId={match.params.connection ?? ''} twoFactorVerifyPath={paths.two_factor_verify} />;
    case 'signup':
      return (
        <SignUp
          redirectUrl={redirectUrl}
          relyingPartyId={relyingPartyId}
          federatedDisplayMode={federatedDisplayMode}
          federatedLanding={federatedLanding}
          signInPath={links.signin}
          verifyMagicLinkPath={paths.verify_magic_link}
          verifyOTPPath={paths.verify_otp}
          twoFactorVerifyPath={paths.two_factor_verify}
        />
      );
    case 'verify_otp':
      return (
        <VerifyChallengeOTP
          redirectUrl={redirectUrl}
          numInputs={6}
          shouldAutoFocus
          signUpPath={paths.signup}
          signInPath={paths.signin}
          twoFactorVerifyPath={paths.two_factor_verify}
        />
      );
    case 'verify_magic_link':
      return <VerifyChallengeMagicLink signInPath={paths.signin} />;
    case 'forgot_password':
      return (
        <ForgotPassword
          successResetRedirect={redirectUrl}
          signInPath={links.signin}
          forgotPasswordSuccessPath={paths.forgot_password_success}
        />
      );
    case 'forgot_password_success':
      return <ForgotPasswordSuccess />;
    case 'reset_password':
      return (
        <ResetPassword redirectUrl={redirectUrl} twoFactorVerifyPath={paths.two_factor_verify} signInPath={paths.signin} />
      );
    case 'account_recovery':
      return (
        <FlowAccountRecovery relyingPartyId={relyingPartyId} signInPath={links.signin} passkeySignInPath={passkeySignInPath} />
      );
    case 'invitation':
      return <InvitationJoin redirectUrl={redirectUrl} signInPath={paths.signin} signUpPath={paths.signup} />;
    case 'two_factor_verify':
      return <TwoFactorVerifyFlow redirectUrl={redirectUrl} signInPath={paths.signin} relyingPartyId={relyingPartyId} />;
    case 'two_factor_setup':
      return (
        <TwoFactorSetupFlow redirectUrl={redirectUrl} twoFactorVerifyPath={paths.two_factor_verify} signInPath={paths.signin} />
      );
    case 'two_factor_setup_magic_link':
      return <TwoFactorSetupMagicLinkFlow token={match.params.token ?? ''} signInPath={paths.signin} />;
    case 'push_approval':
      return <PushApprovalFlow />;
  }
};

const PassflowWrapper: FC<ScreensFlowProps> = ({
  screens,
  federatedDisplayMode = 'redirect',
  federatedLanding = 'app',
  error = undefined,
  relyingPartyId = window.location.hostname,
  pathPrefix,
  routerType = 'browser',
  location: controlledLocation,
  navigate: controlledNavigate,
  ...names
}) => {
  const redirectUrl = redirectUrlOf(names);
  const { error: errorUrlSuccess, message: messageUrlSuccess } = getUrlErrors(redirectUrl);
  // On an app's own page with the flow's browser router, a full address on this origin is a page of the same app: the
  // sign-in moves there in the app, with no new page load. A hash or memory flow, a location the app passes (offered
  // for routers in hash or memory mode) and a hosted login page keep it as an address to load. Only the ending uses the
  // path: the forms send the server the full address, which it checks against the app's registered redirect URLs.
  const followsAddressPath = controlledLocation === undefined && routerType === 'browser';
  // A path stays in the app with every history. The server answers it with the full address it was sent.
  const staysInApp = redirectUrl && (isSameOriginPath(redirectUrl) || (federatedLanding === 'app' && followsAddressPath));
  const appPath = staysInApp ? inAppPath(redirectUrl) : null;
  const inAppAddress = useMemo<InAppAddress | null>(
    () => (redirectUrl && appPath !== null ? { address: redirectUrl, path: appPath } : null),
    [redirectUrl, appPath],
  );
  const { location, navigate, backToForm } = useFlowLocation(routerType, controlledLocation, controlledNavigate);
  const passflow = usePassflow();
  const { federatedLandingOutcome, federatedLandingError } = useContext(NavigationContext);
  const judgesSession = useContext(PassflowContext)?.hosted?.pageSession !== undefined;
  const { ending, retry, finishSignIn } = useSignInEnding();

  // Only a code this tab exchanged arms the forward, never the URL or another
  // sign-in. Settings are read here because `appSettings` state may still be null.
  const forwardedRef = useRef(false);
  // Only the outcome arms the forward; any `passflow` instance reads the tokens from storage, so a newer one changes nothing.
  useEffect(() => {
    if (federatedLanding === 'login-page' && federatedLandingOutcome === 'tokens-in-url') void finishSignIn();
    if (federatedLanding !== 'login-page' || federatedLandingOutcome !== 'signed-in' || forwardedRef.current) return;
    forwardedRef.current = true;

    const forward = async () => {
      try {
        await finishSignIn(redirectUrl, redirectUrl ? undefined : (await passflow.getAppSettings()).defaults?.redirect);
      } catch {
        // No target to forward to: the user stays signed in on this page.
        await finishSignIn();
      }
    };
    void forward();
  }, [federatedLandingOutcome]);

  if (federatedLandingOutcome === 'failed') throw new Error(federatedLandingError ?? passwordlessSignInFailedMessage);

  if (ending !== 'none') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  // On a page that judges the hosted session the form shows this error itself, and an address that needs its company login
  // gets its button there.
  if (errorUrlSuccess && errorUrlSuccess !== COMPANY_LOGIN_REQUIRED_ERROR_ID && !judgesSession) {
    console.error('[passflow] authentication redirect returned an error', {
      error: errorUrlSuccess,
      message: messageUrlSuccess,
    });
    // A federated redirect lands here before SignIn / SignUp mount.
    throw new Error(authRedirectErrorFrom(errorUrlSuccess));
  }

  if (error) throw new Error(error);

  if (!location) return null;

  return (
    <InAppAddressContext.Provider value={inAppAddress}>
      <PassflowRoutes
        screens={screens}
        redirectUrl={redirectUrl}
        federatedDisplayMode={federatedDisplayMode}
        federatedLanding={federatedLanding}
        relyingPartyId={relyingPartyId}
        pathPrefix={pathPrefix}
        location={location}
        navigate={navigate}
        backToForm={backToForm}
        keepsOwnHistory={controlledLocation === undefined && routerType !== 'browser'}
      />
    </InAppAddressContext.Provider>
  );
};

const GuardedFlow = withError(PassflowWrapper, ErrorComponent);

/** The flow at the addresses of the provider's list, with its screens. */
export const ScreensFlow = (props: ScreensFlowProps) => {
  const { screens, pathPrefix, routerType = 'browser', location: appLocation, navigate: appNavigate } = props;
  const [attempt, setAttempt] = useState(0);
  // Read without a hook that throws: a missing provider is the guarded flow's own error.
  const context = useContext(PassflowContext);
  const { clearLandingOutcome } = useContext(NavigationContext);

  const leaveError = () => {
    const hosted = context?.hosted;
    const judgesSession = hosted?.pageSession !== undefined;
    context?.passflow.twoFactor.clearPartialAuthState();

    const from = flowAddress(routerType, appLocation);
    const prefix = pathPrefix === undefined && from ? detectPrefix(from.pathname) : normalizePrefix(pathPrefix);
    const ssoPath = from && judgesSession && !screens ? ssoPathOf(from, prefix) : undefined;
    const signIn = from && signInAddress(from, pathPrefix, judgesSession, screens?.flows.signIn.path ?? ssoPath);

    if (signIn && !appNavigate) {
      const address = `${signIn.pathname}${signIn.search}`;
      if (routerType === 'hash') {
        cleanPageAddress(`#${address}`);
        window.location.reload();
      } else {
        // With the origin: a path that starts with // would load another host.
        window.location.assign(`${window.location.origin}${address}`);
      }
      return;
    }

    cleanPageAddress();
    clearLandingOutcome?.();
    hosted?.clearLanding();
    if (hosted) hosted.issuedAddress.current = undefined;
    // A failed settings read is read again. No settings hook here: it would read them where the flow renders nothing.
    context?.dispatch({ type: 'SET_PASSFLOW_STATE', payload: { hasSettingsError: false, settingsErrorMessage: '' } });
    if (signIn) appNavigate?.(signIn, { replace: false });
    setAttempt((count) => count + 1);
  };

  return (
    <FlowExitContext.Provider value={leaveError}>
      <GuardedFlow key={attempt} {...props} />
    </FlowExitContext.Provider>
  );
};

export const PassflowFlow = (props: PassflowProps) => <ScreensFlow {...props} />;
