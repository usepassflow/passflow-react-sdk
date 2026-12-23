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
import { type InAppAddress, InAppAddressContext, NavigationContext, SearchContext, type SearchSource } from '@/context';
import '@/styles/index.css';
import { ErrorComponent } from '@/components/error';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { withError } from '@/hocs';
import { useNavigation, usePassflow, useSignInEnding } from '@/hooks';
import type { FederatedLanding, SuccessAuthRedirect } from '@/types';
import { authRedirectErrorFrom, getUrlErrors, inAppPath, passwordlessSignInFailedMessage } from '@/utils';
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
  isUnderPrefix,
  matchScreen,
  normalizePrefix,
  screenPath,
  withQuestionMark,
} from './flow-router';

export type { FlowLocation as PassflowFlowLocation, FlowNavigate as PassflowFlowNavigate } from './flow-router';

type PassflowBaseProps = {
  successAuthRedirect?: SuccessAuthRedirect;
  federatedDisplayMode?: 'modal' | 'redirect';
  /**
   * Where a federated redirect comes back. `app` (the default) keeps today's redirect URL. `login-page`, for a hosted
   * login page on a PKCE app, comes back to this page, which exchanges the code and forwards the tokens to
   * `successAuthRedirect`, else the app's default redirect.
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

type PassflowRoutesProps = Required<Pick<PassflowBaseProps, 'federatedDisplayMode' | 'federatedLanding' | 'relyingPartyId'>> &
  Pick<PassflowBaseProps, 'successAuthRedirect' | 'pathPrefix'> & {
    location: FlowLocation;
    navigate: FlowNavigate;
    backToForm?: FlowHistory['backToForm'];
  };

const PassflowRoutes: FC<PassflowRoutesProps> = ({
  successAuthRedirect,
  federatedDisplayMode,
  federatedLanding,
  relyingPartyId,
  pathPrefix,
  location,
  navigate,
  backToForm,
}) => {
  // Fixed from the first URL unless the app names it.
  const [detectedPrefix] = useState(() => detectPrefix(location.pathname));
  const prefix = pathPrefix === undefined ? detectedPrefix : normalizePrefix(pathPrefix);

  const paths = useMemo(
    () => Object.fromEntries(FLOW_SCREENS.map((screen) => [screen, screenPath(screen, prefix)])) as Record<FlowScreen, string>,
    [prefix],
  );

  // The forms navigate through the provider. Registered once, reading the latest
  // `navigate` through a ref: an app's inline `navigate` prop changes every render,
  // and re-registering it would re-render the provider and loop.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const { setNavigate } = useContext(NavigationContext);
  useEffect(() => {
    setNavigate(({ to, search = '', replace = false, fromForm, backToForm: goesBack }) => {
      if (goesBack && backToForm?.()) return;
      const hashAt = to.indexOf('#');
      const hash = hashAt >= 0 ? to.slice(hashAt) : '';
      const target = hashAt >= 0 ? to.slice(0, hashAt) : to;
      const queryAt = target.indexOf('?');
      const pathname = queryAt >= 0 ? target.slice(0, queryAt) : target;
      const query = search || (queryAt >= 0 ? target.slice(queryAt) : '');
      navigateRef.current(
        { pathname, search: withQuestionMark(query), ...(hash ? { hash } : {}) },
        { replace, ...(fromForm && { fromForm }) },
      );
    });
  }, [setNavigate, backToForm]);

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

  const match = matchScreen(location.pathname, prefix);
  // A path inside the flow that names no screen goes to sign-in, keeping its search
  // params. A path outside the flow belongs to the app: the flow renders nothing.
  const strayInsideFlow = !match && isUnderPrefix(location.pathname, prefix);
  useEffect(() => {
    if (strayInsideFlow) navigateRef.current({ pathname: paths.signin, search: location.search }, { replace: true });
  }, [strayInsideFlow, paths.signin, location.search]);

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

  if (!match) return null;

  return (
    <SearchContext.Provider value={searchSource}>
      <FlowScreenView
        match={match}
        paths={paths}
        successAuthRedirect={successAuthRedirect}
        federatedDisplayMode={federatedDisplayMode}
        federatedLanding={federatedLanding}
        relyingPartyId={relyingPartyId}
      />
    </SearchContext.Provider>
  );
};

type FlowScreenViewProps = Pick<
  PassflowRoutesProps,
  'successAuthRedirect' | 'federatedDisplayMode' | 'federatedLanding' | 'relyingPartyId'
> & {
  match: FlowMatch;
  paths: Record<FlowScreen, string>;
};

/** The screen a matched path names, wired to the flow's other screens. */
const FlowScreenView: FC<FlowScreenViewProps> = ({
  match,
  paths,
  successAuthRedirect,
  federatedDisplayMode,
  federatedLanding,
  relyingPartyId,
}) => {
  switch (match.screen) {
    case 'signin':
      return (
        <SignIn
          successAuthRedirect={successAuthRedirect}
          relyingPartyId={relyingPartyId}
          federatedDisplayMode={federatedDisplayMode}
          federatedLanding={federatedLanding}
          signUpPath={paths.signup}
          forgotPasswordPath={paths.forgot_password}
          verifyMagicLinkPath={paths.verify_magic_link}
          verifyOTPPath={paths.verify_otp}
          twoFactorVerifyPath={paths.two_factor_verify}
        />
      );
    case 'signup':
      return (
        <SignUp
          successAuthRedirect={successAuthRedirect}
          relyingPartyId={relyingPartyId}
          federatedDisplayMode={federatedDisplayMode}
          federatedLanding={federatedLanding}
          signInPath={paths.signin}
          verifyMagicLinkPath={paths.verify_magic_link}
          verifyOTPPath={paths.verify_otp}
          twoFactorVerifyPath={paths.two_factor_verify}
        />
      );
    case 'verify_otp':
      return (
        <VerifyChallengeOTP
          successAuthRedirect={successAuthRedirect}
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
          successResetRedirect={successAuthRedirect}
          signInPath={paths.signin}
          forgotPasswordSuccessPath={paths.forgot_password_success}
        />
      );
    case 'forgot_password_success':
      return <ForgotPasswordSuccess />;
    case 'reset_password':
      return (
        <ResetPassword
          successAuthRedirect={successAuthRedirect}
          twoFactorVerifyPath={paths.two_factor_verify}
          signInPath={paths.signin}
        />
      );
    case 'invitation':
      return <InvitationJoin successAuthRedirect={successAuthRedirect} signInPath={paths.signin} signUpPath={paths.signup} />;
    case 'two_factor_verify':
      return (
        <TwoFactorVerifyFlow
          successAuthRedirect={successAuthRedirect}
          signInPath={paths.signin}
          relyingPartyId={relyingPartyId}
        />
      );
    case 'two_factor_setup':
      return (
        <TwoFactorSetupFlow
          successAuthRedirect={successAuthRedirect}
          twoFactorVerifyPath={paths.two_factor_verify}
          signInPath={paths.signin}
        />
      );
    case 'two_factor_setup_magic_link':
      return <TwoFactorSetupMagicLinkFlow token={match.params.token ?? ''} signInPath={paths.signin} />;
    case 'push_approval':
      return <PushApprovalFlow />;
  }
};

const PassflowWrapper: FC<PassflowProps> = ({
  successAuthRedirect,
  federatedDisplayMode = 'redirect',
  federatedLanding = 'app',
  error = undefined,
  relyingPartyId = window.location.hostname,
  pathPrefix,
  routerType = 'browser',
  location: controlledLocation,
  navigate: controlledNavigate,
}) => {
  const { error: errorUrlSuccess, message: messageUrlSuccess } = getUrlErrors(successAuthRedirect);
  // On an app's own page with the flow's browser router, a full address on this origin is a page of the same app: the
  // sign-in moves there in the app, with no new page load. A hash or memory flow, a location the app passes (offered
  // for routers in hash or memory mode) and a hosted login page keep it as an address to load. Only the ending uses the
  // path: the forms send the server the full address, which it checks against the app's registered redirect URLs.
  const followsAddressPath = controlledLocation === undefined && routerType === 'browser';
  const appPath =
    federatedLanding === 'app' && followsAddressPath && successAuthRedirect ? inAppPath(successAuthRedirect) : null;
  const inAppAddress = useMemo<InAppAddress | null>(
    () => (successAuthRedirect && appPath !== null ? { address: successAuthRedirect, path: appPath } : null),
    [successAuthRedirect, appPath],
  );
  const { location, navigate, backToForm } = useFlowLocation(routerType, controlledLocation, controlledNavigate);
  const passflow = usePassflow();
  const { federatedLandingOutcome } = useContext(NavigationContext);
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
        await finishSignIn(
          successAuthRedirect,
          successAuthRedirect ? undefined : (await passflow.getAppSettings()).defaults?.redirect,
        );
      } catch {
        // No target to forward to: the user stays signed in on this page.
        await finishSignIn();
      }
    };
    void forward();
  }, [federatedLandingOutcome]);

  if (federatedLandingOutcome === 'failed') throw new Error(passwordlessSignInFailedMessage);

  if (ending !== 'none') return <SignInEndingScreen ending={ending} onRetry={retry} />;

  if (errorUrlSuccess) {
    console.error('[passflow] authentication redirect returned an error', {
      error: errorUrlSuccess,
      message: messageUrlSuccess,
    });
    // A federated redirect lands here before SignIn / SignUp mount: allow-listed ids keep the server's localized text.
    throw new Error(authRedirectErrorFrom(errorUrlSuccess, messageUrlSuccess));
  }

  if (error) throw new Error(error);

  if (!location) return null;

  return (
    <InAppAddressContext.Provider value={inAppAddress}>
      <PassflowRoutes
        successAuthRedirect={successAuthRedirect}
        federatedDisplayMode={federatedDisplayMode}
        federatedLanding={federatedLanding}
        relyingPartyId={relyingPartyId}
        pathPrefix={pathPrefix}
        location={location}
        navigate={navigate}
        backToForm={backToForm}
      />
    </InAppAddressContext.Provider>
  );
};

export const PassflowFlow = withError(PassflowWrapper, ErrorComponent);
