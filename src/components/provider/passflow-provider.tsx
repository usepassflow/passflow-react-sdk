import {
  ANTI_BOT_FAILED_ERROR_ID,
  ANTI_BOT_HEADER_KEY,
  ANTI_BOT_REQUIRED_ERROR_ID,
  type AntiBotSettings,
  type AntiBotTokenRequest,
  COMPANY_LOGIN_REQUIRED_ERROR_ID,
  type ErrorPayload,
  FETCH_PRIORITY_OIDC,
  Passflow,
  type PassflowConfig,
  PassflowEvent,
  type PassflowEventPayload,
  type PassflowSubscriber,
  parseUpgradeChallenge,
  registerFetchMiddleware,
} from '@passflow/core';
import React, { type FC, type ReactNode, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { detectPrefix, type FlowScreen, matchScreen, readHash } from '@/components/flow/passflow/flow-router';
import { SessionLoadingView } from '@/components/form/hosted-session';
import { bringsLink } from '@/components/provider/gate-decision';
import { HostedSignIn } from '@/components/provider/hosted-sign-in';
import { matchAddress, type ResolvedScreens, resolveScreens } from '@/components/provider/resolve-screens';
import type { PassflowScreens } from '@/components/provider/screens';
import { SignInGate } from '@/components/provider/sign-in-gate';
import { UpgradeProvider, type UpgradeProviderProps } from '@/components/provider/upgrade-provider';
import { useDisposeOnReplace } from '@/components/provider/use-dispose-on-replace';
import { useHostedPage } from '@/components/provider/use-hosted-page';
import { useServerScreens } from '@/components/provider/use-server-screens';
import { readArrival, type SignInGateState, useSignInGate } from '@/components/provider/use-sign-in-gate';
import { ContinuingStatus } from '@/components/ui/continuing-status';
import { LoginScreen } from '@/components/ui/login-screen';
import {
  dialogOutcomeFromError,
  UPGRADE_UNSATISFIABLE_DETAIL,
  upgradeRateLimitedMessage,
} from '@/components/ui/upgrade-dialog/state-mapping';
import { WindowCover } from '@/components/ui/window-cover';
import {
  AuthProvider,
  addressBarSearch,
  defaultNavigate,
  type FederatedLandingOutcome,
  type HandOff,
  type HostedLanding,
  initialState,
  type NavigateFunction,
  NavigationContext,
  type OIDCParentState,
  PassflowContext,
  type PassflowState,
  type PassflowTheme,
  passflowReducer,
  type RouterType,
  routes,
  ThemeContext,
} from '@/context';
import { antiBotHostFor } from '@/hooks/anti-bot-host';
import { useAntiBotFor } from '@/hooks/use-anti-bot';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useAuth } from '@/hooks/use-auth';
import { useHydrated } from '@/hooks/use-hydrated';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { usePageTheme } from '@/hooks/use-page-theme';
import { authRedirectErrorMessage, type RefusedParentId, requestOverMessage, setupErrorMessageFrom } from '@/utils/auth-error';
import { isDevicePagePath } from '@/utils/device-page';
import { submitFormPost } from '@/utils/form-post';
import { startScopes } from '@/utils/hand-off';
import { leaveSearch } from '@/utils/hosted-entry';
import { createWebPlatform, forgetSignOut, rememberSignOut, startHostedSignIn, takeReturnPath } from '@/utils/hosted-sign-in';
import { isSignInPage } from '@/utils/is-sign-in-page';
import {
  adoptServerLastSignInMethod,
  type LastSignInMethod,
  lastSignInMethodOf,
  recordLastSignInMethod,
} from '@/utils/last-sign-in-method';
import { isChallengeAddress, type ParentChallengeMeta, type ParentRequest, readParentRequest } from '@/utils/parent-request';
import { riskIdFor, warmRiskAgents } from '@/utils/risk-ids';
import { isSafeTarget } from '@/utils/safe-target';
import {
  signInSearch,
  twoFactorTokenAppId,
  urlCarriesAccessToken,
  urlCarriesCode,
  urlCarriesEmailChallenge,
  urlCarriesOwnReturn,
  urlCarriesTwoFactorToken,
} from '@/utils/second-factor';
import { asksForForm, isEmailedLinkPage, readParentChallengeIdFromURL, urlWithoutParentChallenge } from '@/utils/url-params';
import { withTimeout } from '@/utils/with-timeout';
import '@/styles/index.css';

export { readParentChallengeIdFromURL };

/** A parent's answer that could not be followed: the page shows this instead of a form or a status. */
const AnswerRefused: FC = () => (
  <LoginScreen
    chrome={{ ...useLoginChrome(), title: 'Something went wrong' }}
    state={{ kind: 'status', tone: 'error', message: authRedirectErrorMessage, testId: 'oidc-answer-refused' }}
  />
);

/** A hosted session the exchange could not step up, with why: the page shows it instead of the sign-in form. */
const StepUpFailed: FC<{ message: string; testId: string }> = ({ message, testId }) => {
  useAppSettings();
  return (
    <LoginScreen
      chrome={{ ...useLoginChrome(), title: 'Extra verification required' }}
      state={{ kind: 'status', tone: 'error', message, testId }}
    />
  );
};

/** The sign-in request is over: the one button leads back to the app, or to a sign-in without the request. */
const RequestOver: FC<{ refusedId: RefusedParentId; meta?: ParentChallengeMeta; home?: string; isHomeKnown: boolean }> = ({
  refusedId,
  meta,
  home,
  isHomeKnown,
}) => {
  useAppSettings();
  const chrome = useLoginChrome();
  const [isLeaving, setIsLeaving] = useState(false);
  // The browser's Back after a sign-in opens its form again: the signed-in user goes on to the app.
  const appHome = useAuth().isSignedIn && refusedId === 'error.auth.flow.parent.completed' ? home : undefined;
  useEffect(() => {
    if (appHome && isHomeKnown) window.location.replace(appHome);
  }, [appHome, isHomeKnown]);
  const canReturn = Boolean(meta?.redirect_uri && isSafeTarget(meta.redirect_uri));
  // The browser's Back can restore this page as it was left: the button must work again.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setIsLeaving(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);
  const returnToApp = () => {
    // An app's own scheme leaves this page open, and its system prompt can be dismissed: the button must work again.
    setIsLeaving(/^https?:/i.test(meta?.redirect_uri ?? ''));
    answerRelyingParty(meta, 'login_required');
  };
  const startAgain = () => {
    setIsLeaving(true);
    window.location.assign(urlWithoutParentChallenge(window.location.href));
  };
  if (appHome) return <SessionLoadingView />;
  return (
    <LoginScreen
      chrome={{ ...chrome, title: 'Sign-in not completed' }}
      state={{
        kind: 'status',
        tone: 'error',
        message: requestOverMessage(refusedId, canReturn),
        testId: 'oidc-request-over',
        primaryAction: canReturn
          ? { label: `Return to ${meta?.app_name?.trim() || 'the service'}`, busy: isLeaving, onClick: returnToApp }
          : { label: 'Start again', busy: isLeaving, onClick: startAgain },
      }}
    />
  );
};

let booleanUpgradeWarned = false;

/**
 * The assurance-upgrade options a consumer may set on `PassflowProvider`.
 *
 * `children`, `enabled` and `backend` are owned by `PassflowProvider` itself:
 * `backend` is a top-level prop (§13.5 — "where your API is" is the headline
 * act, not a nested detail) and `enabled` is decided by the provider, so
 * there is exactly one source for each.
 */
export type PassflowUpgradeOptions = Omit<UpgradeProviderProps, 'children' | 'enabled' | 'backend' | 'failures' | 'signIn'>;

type PassflowProviderProps = PassflowConfig & {
  /** See `PassflowConfig`. Read once, when the provider mounts. */
  keyStoragePrefix?: PassflowConfig['keyStoragePrefix'];
  /** See `PassflowConfig`. Read once, when the provider mounts. */
  tokenExchange?: PassflowConfig['tokenExchange'];
  /** See `PassflowConfig`. Read once, when the provider mounts. */
  platform?: PassflowConfig['platform'];
  /** See `PassflowConfig`. Read once, when the provider mounts. */
  refreshCoordination?: PassflowConfig['refreshCoordination'];
  /** See `PassflowConfig`. Read once, when the provider mounts. */
  refreshStrikes?: PassflowConfig['refreshStrikes'];
  /**
   * See `PassflowConfig`. Same-origin URL of `@passflow/core/anti-bot-worker.js`; the built-in
   * anti-bot check then runs in a Web Worker instead of the main thread. Read once, when the
   * provider mounts.
   */
  antiBotWorkerUrl?: PassflowConfig['antiBotWorkerUrl'];
  /**
   * Device-key proofs at sign-in and refresh, automatic key enrolment after a second factor, and the
   * sign-out on a reused key (all done by `@passflow/core`). Push sign-in approval needs it on the
   * page that approves and the page that turns approvals on. Default false. Read once, when the
   * provider mounts: changing it later has no effect. Ignored in BFF mode.
   */
  deviceKey?: PassflowConfig['deviceKey'];
  /**
   * Only for Passflow's own hosted login page, served from the server's origin: the session is that server's cookie, and
   * the page holds no tokens. See `PassflowConfig`. Default false. Read once, when the provider mounts.
   */
  hostedSession?: PassflowConfig['hostedSession'];
  children: ReactNode;
  /**
   * Asks for a sign-in in place of the children while nobody is signed in, and brings the user back to the page they
   * asked for. The app's settings on the server say where that sign-in is, and `screens` overrides them. `false` shows the children to
   * everybody: for an app with public or server-rendered pages, one that keeps its session on its own server, or one with
   * its own sign-in pages. Only one provider on a page can have it on. Always off with `hostedSession`. Default true.
   */
  signInRequired?: boolean;
  /**
   * Who shows each flow: a screen in the app, Passflow's hosted page, or nobody. A flow that is not listed is where the
   * app's settings on the server have it, else on the hosted page, which needs an app that delivers its tokens in the
   * page and has no client secret. With `signInRequired={false}` a list is the whole list: the server's setting is read only for
   * an empty one, and on a page that opens with a link or a sign-in request. `passflowScreens` is all of our screens. The provider serves the addresses of the flows also with `signInRequired={false}`, but only
   * when a list is given. The next steps of a sign-in, such as a second factor, stay where it started.
   *
   * Not for the Next.js App Router, which does not follow the provider's moves between pages: give `PassflowFlow` a route
   * there.
   */
  screens?: PassflowScreens;
  /**
   * Colours, corners and parts of our screens and components, over the look set in the admin panel. Passflow's hosted
   * pages keep the look of the admin panel, and custom CSS set there can still change what this sets. It is for the whole
   * page: give every provider on a page the same one.
   */
  theme?: PassflowTheme;
  /**
   * What the default addresses of the flows start with, such as `/auth` for `/auth/signin`. For an app that uses
   * `/signin` or another of them itself, or is served under a path. An address the server has stays as it is. Default
   * none: `/signin`.
   */
  pathPrefix?: string;
  /**
   * With `signInRequired` or `screens`: the page of this app that a sign-in outside it comes back to, and where a user
   * who asked for no page ends. Its full address must be among the app's redirect URLs. Default `/`, or the
   * address the server has for the app when that is on this origin.
   */
  redirectUrl?: string;
  /** With `screens`: the domain passkeys belong to. For ones registered for a parent domain. Default: the page's host name. */
  relyingPartyId?: string;
  navigate?: NavigateFunction;
  router?: RouterType;
  /**
   * Where the customer's own API is — domain 2 of §13.5's two-domain
   * interception model. Nothing outside this and Passflow's own API is ever
   * observed, and there is no allow-all opt-in. `string | string[]`, an origin
   * or a same-origin path prefix (`'/api'`).
   */
  backend?: string | string[];
  /**
   * Options for the step-up dialog (automatic assurance upgrade). The dialog
   * is always on and needs no prop: a call the server answers with a step-up
   * challenge opens it, and the call is sent once more after it.
   *
   * A boolean is deprecated and ignored: `true` and `false` both behave as if
   * the prop were not given. (A member of a union type cannot carry
   * `@deprecated`, so the editor does not strike it through.)
   *
   * In token-exchange (BFF) mode the page holds no tokens, so the dialog's
   * step-up is the hosted sign-in: Continue sends the browser there with the
   * challenge's level and age, and it comes back to
   * `upgrade.stepUpRedirectUrl` (default: the origin root, as for sign-in).
   * The user repeats the action after coming back; nothing is sent again.
   * When the hosted sign-in cannot start, the dialog says "Verification is
   * unavailable" instead.
   *
   * The global `window.fetch` patch is a separate, explicit act
   * (`upgrade={{ interceptFetch: true }}`) and stays off by default.
   */
  upgrade?: boolean | PassflowUpgradeOptions;
  /**
   * Where to send a sign-in that lands on this page owing its second factor:
   * a federated redirect on a non-PKCE app comes back with `#tfa_token=` and
   * no tokens. A mounted `PassflowFlow` registers its own (prefixed) route,
   * which wins; set this when the landing page renders no flow, or the flow
   * is mounted elsewhere. Defaults to the address of the step when `screens`
   * has one, else to `routes.two_factor_verify.path`.
   */
  twoFactorVerifyPath?: string;
  /**
   * For the hosted login: the scopes and `state` the app that sent the user here asked for. They decide what goes
   * back to the app after sign-in; unset `scopes` are filled from the app's configuration, else `openid profile`.
   * Read once, when the provider mounts. Leave unset when the flow is embedded in the app itself.
   */
  handOff?: HandOff;
  /**
   * What a click on the Google button does where the browser has its own account picker. Without one, or when the app's
   * settings do not allow it, a click redirects in every mode.
   * - `'native'` (default): every click opens the picker, also after the user closed it.
   * - `'redirect'`: every click redirects, and nothing opens when the page opens. Set it on a page whose origin is not
   *   among the Authorised JavaScript origins of the app's Google client.
   * - `'native-then-redirect'`: a click opens the picker until one click's picker gave no token; later clicks redirect
   *   until the page loads again.
   *
   * Read once, when the provider mounts.
   */
  federatedSignInMode?: PassflowConfig['federatedSignInMode'];
  /**
   * @deprecated Use `federatedSignInMode`, which wins when both are given. `false` means `'redirect'`; `true` changes
   * nothing. Read once, when the provider mounts.
   */
  googleNative?: boolean;
};

/**
 * Passflow auth-endpoint regex used by the OIDC interceptor below.
 * Matches every endpoint that takes credentials + an optional
 * parent_challenge_id so the SDK can inject the parent on outbound
 * POSTs and follow `redirect_url` on responses.
 *
 * The set is canonical with the server's AuthFlow dispatcher; if a
 * new credential endpoint lands server-side, it must be added here.
 *
 *   - /auth/login                      — password login
 *   - /auth/register                   — password sign-up
 *   - /auth/passwordless/start|complete — OTP / magic-link; the status and
 *                                        approval calls take no parent
 *   - /auth/passkey/*                  — passkey registration/auth
 *   - /auth/webauthn/register|authenticate/* — security-key sign-up and
 *                                        sign-in; key management at
 *                                        /user/webauthn takes no parent
 *                                        and is not matched
 *   - /auth/2fa/*                      — second-factor verify
 *   - /auth/validate                   — emailed sign-up / sign-in code
 *   - /auth/federated/start            — federated start (callback is server)
 *   - /auth/federated/native/start|complete — Google sign-in through the
 *                                        browser's picker
 *   - /auth/sso/start                  — SSO start (callback is server)
 *   - /auth/session/exchange           — RFC 8693-style session exchange
 *                                        (ADR-2; activated on Leg 2 of
 *                                        OIDC two-step flows)
 */
export const AUTH_ENDPOINT_PATTERN =
  /\/auth\/(login|register|passwordless\/(start|complete)|passkey|webauthn\/(register|authenticate)|2fa|validate|session\/exchange)\b|\/auth\/federated\/(start|native)\b|\/auth\/sso\/start\b/;

/**
 * The passwordless status poll. Under a parent, the approved answer is `{ redirect_url }`, which the interceptor
 * follows. It is follow-only: the poll takes no parent, so its request body is never rewritten.
 */
export const PASSWORDLESS_STATUS_PATTERN = /\/auth\/passwordless\/status\b/;

/**
 * The answer that confirms a two-factor setup can carry the recovery codes and the parent's `redirect_url` together.
 * It is not followed here: the setup screen follows it once the user has saved the codes.
 */
export const ENROLLMENT_CONFIRM_PATTERN = /\/auth\/2fa\/setup\/confirm\b/;

// Captured at module evaluation — before React mounts and before any
// consumer-side router can rewrite the URL. The provider's mount-time
// read stays primary (a consumer could mount the SDK long after boot,
// on a different URL); this is the fallback that makes the OIDC opt-in
// immune to mount-vs-navigation timing. Observed in the field: the
// OIDF conformance login intermittently proceeded as a plain
// first-party login (tokens in the response, no redirect_url) because
// the whole OIDC layer keyed off a single mount-time read.
const bootParentChallengeId = readParentChallengeIdFromURL();

/**
 * The RFC 8628 device verification page (`/oidc/device`, under any prefix) is the ONE auth surface
 * that must never silently exchange an existing session. A device grant is
 * approved only through the explicit authenticate → user_code confirmation →
 * approve path (see `useDeviceVerify` + src/web/oidc/device_verify.go). Letting
 * the exchange-on-mount probe solve a device parent would approve a grant with
 * no §5.4 code check — the STORM-2372 device-code phishing attack. The server
 * now refuses this at `/auth/session/exchange` too; this is the client half of
 * the same guard, so the probe never even fires here.
 */
const isDeviceVerificationURL = (): boolean => typeof window !== 'undefined' && isDevicePagePath(window.location.pathname);

/** Nobody is logged in by these screens. */
const LOGGED_OUT_SCREENS: (FlowScreen | undefined)[] = ['account_recovery', 'reset_password'];

/**
 * The account recovery or the password reset: at its address in `screens`, or at the flow's own path under any prefix,
 * also at a hash route. The person cannot log in, so the live session of another person must not finish their login
 * request. The login after it does.
 */
const isLoggedOutPage = (screens: ResolvedScreens): boolean => {
  if (typeof window === 'undefined') return false;
  const { pathname } = window.location;
  const [own, atHash] = [pathname, readHash().pathname].map((path) => matchScreen(path, detectPrefix(path)));
  return [matchAddress(pathname, screens) ?? own, atHash].some((match) => LOGGED_OUT_SCREENS.includes(match?.screen));
};

/**
 * Set once the OIDC interceptor has started following a server-issued
 * `redirect_url`. Module-level on purpose: it is read by the credential forms,
 * which are siblings of the provider rather than children of a context it could
 * publish through, and its lifetime is exactly one page — the navigation it
 * records is what ends that page.
 */
let oidcRedirectFollowed = false;

/**
 * Has the OIDC interceptor already taken ownership of the post-login navigation?
 *
 * A credential form MUST NOT navigate after a successful login when this is
 * true. Two navigations do not queue — the second cancels the first, and the
 * first is the one that completes the OIDC flow:
 *
 *   1. The interceptor calls `window.location.assign(redirect_url)` to hand the
 *      authorization code back to the RP (a CLI's `127.0.0.1:<port>/callback`,
 *      a web RP's `redirect_uri`, …).
 *   2. `window.location.assign` does not halt script execution, so the form's
 *      success handler keeps running and sets `window.location.href` to the
 *      app's default post-login page.
 *   3. The browser drops the in-flight request from (1) and goes to (2).
 *
 * Whether (1) has already been delivered when (2) lands is pure scheduling, so
 * this presents as a flake rather than a clean break. Measured against the CLI
 * loopback flow (RFC 8252 §7.3): roughly a third of real browser sign-ins had
 * the GET to the CLI's loopback port aborted mid-flight, and the CLI then sat
 * waiting for a callback that had already been cancelled until it timed out.
 */
export const hasFollowedOIDCRedirect = (): boolean => oidcRedirectFollowed;

/**
 * Records how a sign-in under an OIDC parent was made, from the answer the server gave it. Only an answer that
 * completed the sign-in names the method; any other answer leaves the record as it is.
 */
const recordAnswerSignInMethod = (appId: string | undefined, signInMethod: unknown): void => {
  if (signInMethod === 'google' || signInMethod === 'other') recordLastSignInMethod(appId, signInMethod);
};

/** What became of a completed sign-in's answer: followed for the parent, refused as a parent's answer, or not one. */
export type ParentAnswer = 'followed' | 'refused' | 'none';

/**
 * Follows the answer an OIDC parent gives to a completed sign-in, and reports what became of it.
 * Such an answer is `form_post` alone or `redirect_url` alone: the relying party's callback with its code, and never
 * tokens. The request interceptor only runs on a page whose URL names the parent; an emailed link does not, yet the
 * server still answers for the parent the challenge was started under. When the interceptor did follow the answer,
 * nothing is done twice. A parent's answer that cannot be posted, or whose address is not safe, is `refused`: there is
 * no session to end in, so the caller shows an error.
 */
export const followParentAnswer = (answer: unknown, appId?: string): ParentAnswer => {
  if (typeof answer !== 'object' || answer === null) return 'none';
  const {
    form_post: formPost,
    redirect_url: redirectUrl,
    sign_in_method: signInMethod,
    ...rest
  } = answer as Record<string, unknown>;
  // Anything that makes a session of its own (tokens in the body or in cookies, the hosted session, a code, a pending
  // factor) is not a parent's answer: its `redirect_url` is a target the server has to check first.
  const ownSession = [
    'access_token',
    'id_token',
    'refresh_token',
    'code',
    'tfa_token',
    'token_delivery',
    'hosted_session',
  ].some((key) => Boolean(rest[key]));
  if (ownSession) return 'none';
  if (typeof formPost === 'object' && formPost !== null) {
    const { action, fields } = formPost as { action?: unknown; fields?: unknown };
    if (typeof action !== 'string' || !isSafeTarget(action) || typeof fields !== 'object' || fields === null) return 'refused';
    if (!oidcRedirectFollowed) {
      recordAnswerSignInMethod(appId, signInMethod);
      submitFormPost(action, fields as Record<string, string>);
    }
    return 'followed';
  }
  if (typeof redirectUrl !== 'string' || !redirectUrl) return 'none';
  if (!isSafeTarget(redirectUrl)) return 'refused';
  if (!oidcRedirectFollowed) {
    recordAnswerSignInMethod(appId, signInMethod);
    window.location.assign(redirectUrl);
  }
  return 'followed';
};

/**
 * Install the global OIDC AuthFlow interceptor on `fetch` and
 * `XMLHttpRequest`. The interceptor:
 *
 *   1. Injects `parent_challenge_id` on every Passflow auth POST
 *      body (when one is present on the SDK's host URL).
 *   2. Watches Passflow auth responses for a JSON answer and executes
 *      it: `{ redirect_url: "..." }` is followed with
 *      `window.location.assign(redirect_url)`, and
 *      `{ form_post: { action, fields } }` is submitted as a hidden POST
 *      form (OIDC response_mode=form_post).
 *
 * Why both fetch and XHR: `@passflow/core` uses axios, which on the
 * browser delegates to XMLHttpRequest. Other consumer code (and the
 * SDK's own `/oidc/requests/{id}` GET) uses fetch. Patching both
 * keeps the interceptor uniform.
 *
 * No-op when `parent_challenge_id` is absent from the URL.
 *
 * Implementation note: previously this hook lived in the bundled
 * login-app at `login-app/src/App.tsx::useAuthFlowInterceptor`.
 * Moved into the SDK so any Passflow consumer that mounts
 * `<PassflowProvider>` gets full OIDC RP integration automatically.
 */
const useOIDCInterceptor = (
  parentChallengeId: string | undefined,
  onRefused: () => void,
  // A ref, so the interceptor is not reinstalled when discovery sets the app id.
  appIdRef: { readonly current: string | undefined },
  // Read at request time: the provider replaces its instance, and with it the Passflow URL, without reinstalling this.
  currentPassflow: () => Passflow | undefined,
): void => {
  useEffect(() => {
    if (!parentChallengeId || typeof window === 'undefined') {
      return;
    }

    // Match only the Passflow origin: the URL's path there, or `null` for any other origin. A relative URL resolves
    // against the document's base URL, as the browser resolves it when sending the request.
    const passflowPathname = (url: string): string | null => {
      const passflowUrl = currentPassflow()?.url;
      if (!passflowUrl) return null;
      try {
        const parsed = new URL(url, document.baseURI);
        return parsed.origin === new URL(passflowUrl, document.baseURI).origin ? parsed.pathname : null;
      } catch {
        return null;
      }
    };
    const isAuthURL = (url: string): boolean => {
      const pathname = passflowPathname(url);
      return pathname !== null && AUTH_ENDPOINT_PATTERN.test(pathname);
    };
    const followsAnswer = (url: string): boolean => {
      const pathname = passflowPathname(url);
      return (
        pathname !== null &&
        !ENROLLMENT_CONFIRM_PATTERN.test(pathname) &&
        (AUTH_ENDPOINT_PATTERN.test(pathname) || PASSWORDLESS_STATUS_PATTERN.test(pathname))
      );
    };
    // The final response URL, after any HTTP redirect, must pass the same test as the request: match only the Passflow
    // origin, at an endpoint whose answer is followed. Empty means unknown, and the request URL alone decides.
    const answeredByPassflow = (responseUrl: string): boolean => !responseUrl || followsAnswer(responseUrl);

    const injectParentChallenge = (raw: string | null | undefined): string | undefined => {
      if (!raw) return undefined;
      try {
        const obj = JSON.parse(raw) as Record<string, unknown>;
        if ('parent_challenge_id' in obj) return undefined;
        obj.parent_challenge_id = parentChallengeId;
        return JSON.stringify(obj);
      } catch {
        return undefined;
      }
    };

    const followRedirectURL = (raw: string | null | undefined): void => {
      if (!raw) return;
      try {
        const obj = JSON.parse(raw) as {
          redirect_url?: unknown;
          form_post?: { action?: unknown; fields?: unknown } | null;
          sign_in_method?: unknown;
        };
        // Claim the navigation BEFORE starting it. `assign` and `submit` do not
        // stop JavaScript: the credential form's own success handler runs right
        // after this and would otherwise navigate on top of us. See
        // `hasFollowedOIDCRedirect` for why that is fatal, not cosmetic.
        // An answer that cannot be followed is claimed too: nothing may navigate in its place, and the page ends
        // in an error.
        const refuse = (): void => {
          oidcRedirectFollowed = true;
          onRefused();
        };
        const formPost = obj.form_post;
        if (typeof formPost === 'object' && formPost !== null) {
          const { action, fields } = formPost;
          if (typeof action !== 'string' || !isSafeTarget(action) || typeof fields !== 'object' || fields === null) {
            refuse();
            return;
          }
          // response_mode=form_post: the RP takes the code as a POST body.
          oidcRedirectFollowed = true;
          recordAnswerSignInMethod(appIdRef.current, obj.sign_in_method);
          submitFormPost(action, fields as Record<string, string>);
          return;
        }
        if (typeof obj.redirect_url === 'string' && obj.redirect_url) {
          if (!isSafeTarget(obj.redirect_url)) {
            refuse();
            return;
          }
          oidcRedirectFollowed = true;
          recordAnswerSignInMethod(appIdRef.current, obj.sign_in_method);
          window.location.assign(obj.redirect_url);
        }
      } catch {
        // Non-JSON — ignore.
      }
    };

    // fetch() interceptor (covers code paths that use the platform fetch API).
    //
    // Installed through the core's fetch registry rather than by assigning
    // `window.fetch` here. Two features that each capture and restore the
    // global compose as `A(B(native))`, and whichever cleanup runs first
    // restores a fetch that predates the other patch — so one interceptor
    // disappears non-deterministically (architecture §13.5, "the OIDC
    // collision: 'untouched' is withdrawn"). The registry owns the single
    // patch, reference-counts it, and never restores over a foreign patch.
    //
    // Priority matters behaviourally: OIDC is the OUTER layer
    // (`FETCH_PRIORITY_OIDC` = 10, outside `FETCH_PRIORITY_UPGRADE` = 20) so it
    // still observes the response the caller actually receives — including a
    // replayed one — which is what it reads `redirect_url` from. The logic
    // below is unchanged from the hand-rolled patch: `next` stands exactly
    // where the captured `originalFetch` stood.
    const unregisterFetchMiddleware = registerFetchMiddleware(
      async (next, input, init) => {
        let url = '';
        if (typeof input === 'string') url = input;
        else if (input instanceof URL) url = input.toString();
        else if (input instanceof Request) url = input.url;

        const method = init?.method?.toUpperCase() ?? 'GET';
        let outInit = init;
        if (method === 'POST' && isAuthURL(url) && typeof init?.body === 'string') {
          const rewritten = injectParentChallenge(init.body);
          if (rewritten !== undefined) outInit = { ...init, body: rewritten };
        }

        const response = await next(input, outInit);

        if (response.ok && followsAnswer(url) && answeredByPassflow(response.url)) {
          try {
            const cloned = response.clone();
            const text = await cloned.text();
            followRedirectURL(text);
          } catch {
            // ignore
          }
        }

        return response;
      },
      { priority: FETCH_PRIORITY_OIDC, name: 'passflow-oidc-authflow' },
    );

    // XMLHttpRequest interceptor — `@passflow/core` uses axios, which in
    // the browser uses XHR under the hood. The fetch interceptor above
    // does NOT catch those calls.
    const OriginalXHROpen = XMLHttpRequest.prototype.open;
    const OriginalXHRSend = XMLHttpRequest.prototype.send;

    // `isAuth` gates the parent injection; `follows` gates following `redirect_url` in the answer.
    type XHRTracker = { method?: string; url?: string; isAuth?: boolean; follows?: boolean };
    const tracker = new WeakMap<XMLHttpRequest, XHRTracker>();

    XMLHttpRequest.prototype.open = function (
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      ...rest: unknown[]
    ): void {
      const urlStr = typeof url === 'string' ? url : url.toString();
      tracker.set(this, {
        method: method?.toUpperCase(),
        url: urlStr,
        isAuth: isAuthURL(urlStr),
        follows: followsAnswer(urlStr),
      });
      this.addEventListener('load', () => {
        const meta = tracker.get(this);
        if (!meta?.follows) return;
        if (this.status >= 200 && this.status < 300 && answeredByPassflow(this.responseURL)) {
          // Server returns 200 + JSON body { redirect_url } or
          // { form_post: { action, fields } } when an AuthFlow parent
          // (OIDC, federated) needs the SPA to navigate.
          followRedirectURL(typeof this.responseText === 'string' ? this.responseText : null);
        }
      });
      // @ts-expect-error spread into open's varargs signature
      OriginalXHROpen.call(this, method, url, ...rest);
    };

    XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null): void {
      const meta = tracker.get(this);
      let outBody: Document | XMLHttpRequestBodyInit | null | undefined = body;
      if (meta?.isAuth && meta.method === 'POST' && typeof body === 'string') {
        const rewritten = injectParentChallenge(body);
        if (rewritten !== undefined) outBody = rewritten;
      }
      OriginalXHRSend.call(this, outBody as Document | XMLHttpRequestBodyInit | null);
    };

    return () => {
      // Fetch teardown is the registry's: it removes the one patch on the last
      // registration's removal and declines to restore over a stranger's patch.
      // Nothing here captures or restores `window.fetch`.
      unregisterFetchMiddleware();
      XMLHttpRequest.prototype.open = OriginalXHROpen;
      XMLHttpRequest.prototype.send = OriginalXHRSend;
    };
  }, [parentChallengeId, onRefused, currentPassflow]);
};

/**
 * Where the exchange-on-mount probe stands.
 *
 *   - `idle`: nothing attempted yet (no parent, or the app id is unknown).
 *   - `exchanging`: the exchange is in flight, or it answered and the browser is
 *     on its way back to the relying party.
 *   - `upgrade_required`: the hosted session needs a step-up before it can be
 *     exchanged, and the step-up dialog is open.
 *   - `fallback_to_login`: no usable hosted session; the sign-in form renders.
 *   - `unsatisfiable`: no factor of this account reaches the level; the page says so, with no form.
 *   - `rate_limited`: the step-up hit the server's rate limit; the page says how long to wait, with no form.
 *   - `request_over`: the server named the sign-in request as expired, completed or unknown; the page says so, with no
 *     form and no exchange.
 */
type ExchangeState =
  | 'idle'
  | 'exchanging'
  | 'upgrade_required'
  | 'fallback_to_login'
  | 'unsatisfiable'
  | 'rate_limited'
  | 'request_over';

/** An OIDC error sent back to the relying party instead of rendering a form. */
type RelyingPartyError = 'login_required' | 'interaction_required' | 'unmet_authentication_requirements';

const relyingPartyErrorDescriptions: Record<RelyingPartyError, string> = {
  login_required: 'user is not authenticated',
  interaction_required: 'user interaction is required',
  unmet_authentication_requirements: 'the authentication requirements could not be met',
};

/**
 * Sends an OIDC error to the parent's `redirect_uri`, in the parent's
 * `response_mode`: a hidden POST form for `form_post`, a query-string
 * navigation otherwise. Returns false when the metadata has no `redirect_uri`
 * (its fetch failed) or one that is not safe, leaving the caller to render the form.
 */
const answerRelyingParty = (meta: ParentChallengeMeta | undefined, error: RelyingPartyError): boolean => {
  if (!meta?.redirect_uri || !isSafeTarget(meta.redirect_uri)) return false;
  const fields: Record<string, string> = { error, error_description: relyingPartyErrorDescriptions[error] };
  if (meta.state) fields.state = meta.state;
  if (meta.issuer) fields.iss = meta.issuer;
  if (meta.response_mode === 'form_post') {
    submitFormPost(meta.redirect_uri, fields);
    return true;
  }
  const dest = new URL(meta.redirect_uri);
  for (const [key, value] of Object.entries(fields)) dest.searchParams.set(key, value);
  window.location.assign(dest.toString());
  return true;
};

/**
 * Does a 200 from the exchange carry an answer the OIDC interceptor executes
 * (`redirect_url` or `form_post`)? The interceptor is the sole owner of that
 * navigation: it reads the response before this hook does, and a second
 * navigation from here would re-present the single-use authorization code.
 */
const carriesAnswer = async (res: Response): Promise<boolean> => {
  try {
    const body = (await res.json()) as { redirect_url?: unknown; form_post?: unknown };
    return Boolean(body.redirect_url) || Boolean(body.form_post);
  } catch {
    return false;
  }
};

const readBody = async (res: Response): Promise<unknown> => {
  try {
    return await res.json();
  } catch {
    return undefined;
  }
};

/** How long the continuing status waits for one answer: the app id, the parent or the exchange. Then the form shows. */
const EXCHANGE_ANSWER_LIMIT_MS = 10_000;

/**
 * Exchange-on-mount: when a parent challenge is on the URL, ask
 * /auth/session/exchange whether the hosted session cookie can answer it
 * without a sign-in form. The request carries the cookie only
 * (`credentials: 'include'`), never stored tokens; the server is the sole judge
 * of the session, including `prompt=login` and `max_age`.
 *
 * The parent is read first. When the server names it as over, there is no
 * exchange and no form, also under `prompt=none`: the page says so
 * (`request_over`), and nothing goes to the relying party before a click. An
 * address with a `challenge_id` ignores that refusal and takes the exchange.
 *
 * The answers:
 *
 *   - 200 `{ redirect_url }` or `{ form_post }` → the OIDC interceptor executes
 *     it; the hook stays `exchanging` so no form flashes while the page leaves.
 *     A 200 with neither renders the form.
 *   - 401 / 400 → no usable hosted session: the form, or `login_required` to
 *     the relying party under `prompt=none`.
 *   - 403 → the session falls short. Under `prompt=none` that is
 *     `interaction_required` to the relying party. Otherwise the body is read
 *     with core's `parseUpgradeChallenge`, `available_factors` and
 *     `sign_in_required` included:
 *     - `sign_in_required: true`, or a body naming neither `acr_values` nor
 *       `max_age` → the form, with no step-up.
 *     - Otherwise the step-up dialog opens through `passflow.hostedUpgrade`
 *       (`upgrade_required`), offering exactly the server's factors.
 *     - Step-up succeeds → exactly one more exchange. A 200 answer completes;
 *       a 401 renders the form; anything else sends
 *       `unmet_authentication_requirements` to the relying party.
 *     - Step-up ends in sign-in required (an older server's empty
 *       `available_factors`) or insufficient → the form.
 *     - Unsatisfiable (no factor of this account reaches the level) →
 *       `unsatisfiable`: the page says why. No form, since a fresh sign-in
 *       would not meet it either, and nothing goes to the relying party.
 *     - Rate limited → `rate_limited`: the page says how long to wait.
 *     - Cancelled or any other failure → when the refusal named `acr_values`
 *       the relying party gets `unmet_authentication_requirements`; when it
 *       named only `max_age`, the form renders so the user can sign in again.
 *   - Any other status, a network error, or no answer in time → the form.
 *
 * There is no exchange on the account recovery and the password reset, nor at the form after them in the same page load,
 * nor on a page opened with the error of an address that needs its company login. With `prompt=login` in the address or
 * an emailed link neither, but a request that is over still says so.
 *
 * An error for the relying party needs the parent's `redirect_uri`; without
 * it the form renders instead.
 */
const useSessionExchangeOnMount = (
  parentChallengeId: string | undefined,
  landedWithTwoFactorToken: boolean,
  // Read at call time: the provider replaces its instance while the exchange runs, and only the current one steps up.
  currentPassflow: () => Passflow,
  appId: string | undefined,
  // Those of the app's own list: the first render does not know the server's.
  ownScreens: () => ResolvedScreens,
  isDiscoveringAppId: boolean,
): {
  exchangeState: ExchangeState;
  parentMeta?: ParentChallengeMeta;
  refusedId?: RefusedParentId;
  stepUpFailure?: string;
} => {
  const [stepUpFailure, setStepUpFailure] = useState<string | undefined>(undefined);
  const [parentMeta, setParentMeta] = useState<ParentChallengeMeta | undefined>(undefined);
  const [refusedId, setRefusedId] = useState<RefusedParentId | undefined>(undefined);
  const attemptedRef = useRef(false);
  // The person was sent to their company's login: the live session of another account must not finish the request. Read
  // in the first render, because the sign-in form takes the error out of the address.
  const [needsCompanyLogin] = useState(
    () => new URLSearchParams(addressBarSearch.read()).get('error') === COMPANY_LOGIN_REQUIRED_ERROR_ID,
  );
  // The page before this one asked for the form, such as the account recovery. An emailed link ends the login itself.
  // The request is read all the same: it may be over.
  const [needsForm] = useState(() => asksForForm() || isEmailedLinkPage());
  // A landing that owes its second factor finishes that sign-in: the 2FA screen, not an exchange of another session.
  // Never auto-exchange on the device verification page — that would approve
  // a device grant with no user_code check (see isDeviceVerificationURL).
  // Nor on the recovery and the reset, for the life of this page load: the login form after them does not exchange either.
  const [mayExchange] = useState(
    () =>
      parentChallengeId !== undefined &&
      !landedWithTwoFactorToken &&
      !needsCompanyLogin &&
      !isDeviceVerificationURL() &&
      !isLoggedOutPage(ownScreens()),
  );
  // From the first render, so that the form is mounted once, when it is needed: a form that is replaced loses what was typed.
  const [exchangeState, setExchangeState] = useState<ExchangeState>(mayExchange && !needsForm ? 'exchanging' : 'idle');

  useEffect(() => {
    if (!parentChallengeId || !mayExchange || attemptedRef.current) {
      return;
    }
    const showForm = () => setExchangeState('fallback_to_login');
    // Wait until appId has been discovered before attempting the
    // exchange — otherwise the request 400s on "Application ID is
    // missing from request". Not found, or not in time: the form.
    if (!appId) {
      // An id that comes later starts no exchange: it could replace the form.
      const giveUp = () => {
        attemptedRef.current = true;
        showForm();
      };
      if (!isDiscoveringAppId) {
        giveUp();
        return;
      }
      const timer = setTimeout(giveUp, EXCHANGE_ANSWER_LIMIT_MS);
      return () => clearTimeout(timer);
    }
    attemptedRef.current = true;

    // The Passflow URL core sends every other call to, normalized by core (its default included), and the origin the
    // interceptor matches.
    const base = currentPassflow().url;

    const send = (antiBotToken?: string): Promise<Response> => {
      const passflow = currentPassflow();
      const answer = fetch(`${base}/auth/session/exchange`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          // App middleware reads X-Passflow-ClientID; without it the
          // request gets 400 "Application ID is missing from request".
          'X-Passflow-ClientID': appId,
          ...(antiBotToken ? { [ANTI_BOT_HEADER_KEY]: antiBotToken } : {}),
          ...(passflow.hostedSession ? { 'X-Passflow-CSRF': '1', 'X-Passflow-DeviceID': passflow.getDeviceId() } : {}),
        },
        body: JSON.stringify({ parent_challenge_id: parentChallengeId }),
      });
      return withTimeout(answer, EXCHANGE_ANSWER_LIMIT_MS);
    };

    // The exchange can be refused for a missing or failed human check (403 `anti_bot.required` or `anti_bot.failed`),
    // and it goes once more with a value. A refusal that names the check (`anti_bot`) is answered for that check,
    // whatever the app's bot mode; one that names none is a human_only app's own check. Under `prompt=none` nothing
    // may ask the user for anything, so a check that needs a widget is not run and the refusal takes the usual path.
    const exchange = async (promptNone: boolean): Promise<Response> => {
      const res = await send();
      if (res.status !== 403) return res;
      const body = (await readBody(res.clone())) as { error?: { id?: unknown }; anti_bot?: AntiBotSettings } | undefined;
      const id = body?.error?.id;
      const named = typeof body?.anti_bot?.provider === 'string' ? body.anti_bot : undefined;
      let request: AntiBotTokenRequest | undefined;
      if (named && (id === ANTI_BOT_REQUIRED_ERROR_ID || id === ANTI_BOT_FAILED_ERROR_ID)) {
        if (promptNone && named.provider !== 'builtin') return res;
        request = { operation: 'session.exchange', settings: { bot_mode: 'human_only', anti_bot: named } };
      } else if (id === ANTI_BOT_REQUIRED_ERROR_ID) {
        if (promptNone) {
          const own = await currentPassflow()
            .getAppSettings()
            .then((settings) => settings.anti_bot?.provider ?? 'builtin')
            .catch(() => undefined);
          if (own !== 'builtin') return res;
        }
        request = { operation: 'session.exchange' };
      }
      if (!request) return res;
      const antiBotToken = await currentPassflow()
        .antiBotToken(request)
        .catch(() => undefined);
      return antiBotToken ? send(antiBotToken) : res;
    };

    const run = async () => {
      // The parent's metadata: where an error for the relying party goes
      // (`redirect_uri`, `state`, `response_mode`), whether it asked for
      // `prompt=none`, and the app name for the continuing status.
      // Without it no relying-party answer is possible, but the exchange still
      // decides between leaving and the form.
      const parent = await withTimeout(readParentRequest(base, parentChallengeId), EXCHANGE_ANSWER_LIMIT_MS).catch(
        (): ParentRequest => ({}),
      );
      const { meta, refusedId }: ParentRequest = parent.refusedId && isChallengeAddress() ? {} : parent;
      setParentMeta(meta);
      if (refusedId) {
        setRefusedId(refusedId);
        setExchangeState('request_over');
        return;
      }

      if (needsForm) {
        showForm();
        return;
      }
      const answerOrShowForm = (error: RelyingPartyError) => {
        if (!answerRelyingParty(meta, error)) showForm();
      };

      try {
        const res = await exchange(meta?.oidc_prompt_none === true);
        if (res.ok) {
          if (!(await carriesAnswer(res))) showForm();
          return;
        }
        if (res.status === 401 || res.status === 400) {
          if (meta?.oidc_prompt_none) answerOrShowForm('login_required');
          else showForm();
          return;
        }
        if (res.status !== 403) {
          showForm();
          return;
        }
        if (meta?.oidc_prompt_none) {
          answerOrShowForm('interaction_required');
          return;
        }

        const challenge = parseUpgradeChallenge(403, (name) => res.headers.get(name), await readBody(res));
        if (
          !challenge ||
          challenge.signInRequired === true ||
          (challenge.acrValues === undefined && challenge.maxAge === undefined)
        ) {
          showForm();
          return;
        }

        setExchangeState('upgrade_required');
        try {
          await currentPassflow().hostedUpgrade.elevate(challenge, { kind: 'imperative' });
        } catch (error) {
          const outcome = dialogOutcomeFromError(error);
          if (outcome === 'sign-in-required' || outcome === 'insufficient') {
            showForm();
          } else if (outcome === 'unsatisfiable') {
            setStepUpFailure(UPGRADE_UNSATISFIABLE_DETAIL);
            setExchangeState('unsatisfiable');
          } else if (outcome === 'rate-limited') {
            const { retryAfter, message } = error as { retryAfter?: number; message?: string };
            setStepUpFailure(upgradeRateLimitedMessage(retryAfter, message || undefined));
            setExchangeState('rate_limited');
          } else if (challenge.acrValues !== undefined) {
            answerOrShowForm('unmet_authentication_requirements');
          } else {
            showForm();
          }
          return;
        }

        setExchangeState('exchanging');
        const retry = await exchange(meta?.oidc_prompt_none === true);
        if (retry.ok) {
          if (!(await carriesAnswer(retry))) showForm();
          return;
        }
        if (retry.status === 401) {
          showForm();
          return;
        }
        answerOrShowForm('unmet_authentication_requirements');
      } catch {
        showForm();
      }
    };

    void run();
  }, [parentChallengeId, appId, isDiscoveringAppId]);

  return { exchangeState, parentMeta, refusedId, stepUpFailure };
};

/**
 * Context surface exposed to children so the SDK's own components
 * (or consumer code) can read the OIDC parent-challenge state.
 */
export type OIDCExchangeContextValue = {
  parentChallengeId?: string;
  parentMeta?: ParentChallengeMeta;
  exchangeState: ExchangeState;
};

/** The operations whose failure ends a first-factor attempt. A second-factor failure is not one: the user may retry. */
const FIRST_FACTOR_OPERATIONS: ReadonlySet<ErrorPayload['operation']> = new Set<ErrorPayload['operation']>([
  'sign-in',
  'sign-up',
  'passwordless.start',
  'passwordless.complete',
  'passkey.authenticate',
  'passkey.register',
  'federated.popup',
  'federated.redirect',
  'federated.native',
  'sso.redirect',
  'invitation.join',
  'password-reset.complete',
]);

/**
 * Whether a sign-in event itself carries a session: tokens, tokens the server delivered as cookies, or the hosted
 * login page's own session. An answer that only continues the sign-in elsewhere (an OIDC parent's `redirect_url`) carries none.
 */
const eventCarriesSession = (tokens: unknown): boolean => {
  if (typeof tokens !== 'object' || tokens === null) return false;
  const {
    access_token: accessToken,
    id_token: idToken,
    token_delivery: tokenDelivery,
    hosted_session: hostedSession,
  } = tokens as Record<string, unknown>;
  return Boolean(accessToken || idToken || tokenDelivery) || hostedSession === true;
};

type SessionEventPayload = { tokens?: unknown; origin?: string; source?: string } | undefined;

/**
 * Remembers which method this browser signs in with, so the next visit can offer it first.
 *
 * The method is noted when an attempt starts on a page with no session (a start while signed in is a step-up, and
 * forgets it), and written once that attempt ends in a session on this page: a first sign-in, a sign-up, or a second
 * factor completed after it. A failed first-factor attempt or a sign-out forgets it, so a later unrelated sign-in
 * writes nothing. Landings are recorded by the landing handler, and answers under an OIDC parent by the interceptor.
 *
 * A finished sign-in of this tab also ends what `rememberSignOut` keeps.
 */
const useLastSignInRecorder = (passflow: Passflow, appIdRef: { readonly current: string | undefined }): void => {
  // The method and the app it was noted for: a method noted for another app is not written.
  const methodRef = useRef<{ method: LastSignInMethod; appId: string | undefined } | null>(null);

  useEffect(() => {
    const subscriber: PassflowSubscriber = {
      onAuthChange: (eventType, payload) => {
        switch (eventType) {
          case PassflowEvent.SignInStart:
          case PassflowEvent.RegisterStart:
            methodRef.current = passflow.isAuthenticated()
              ? null
              : {
                  method: lastSignInMethodOf((payload as { provider?: string } | undefined)?.provider),
                  appId: appIdRef.current,
                };
            return;
          case PassflowEvent.SignOut:
            methodRef.current = null;
            return;
          case PassflowEvent.Error:
            if (FIRST_FACTOR_OPERATIONS.has((payload as ErrorPayload | undefined)?.operation)) methodRef.current = null;
            return;
          case PassflowEvent.SignIn:
          case PassflowEvent.Register:
          case PassflowEvent.TwoFactorVerified: {
            const noted = methodRef.current;
            const event = payload as SessionEventPayload;
            if (event?.origin === 'other-tab') return;
            if (eventCarriesSession(event?.tokens)) forgetSignOut(passflow.appId);
            if (!noted) return;
            if (event?.source === 'oidc-landing' || event?.source === 'federated-landing') return;
            if (!eventCarriesSession(event?.tokens)) return;
            methodRef.current = null;
            if (noted.appId !== appIdRef.current) return;
            recordLastSignInMethod(noted.appId, noted.method);
            return;
          }
          default:
            return;
        }
      },
    };

    passflow.subscribe(subscriber, [
      PassflowEvent.SignInStart,
      PassflowEvent.RegisterStart,
      PassflowEvent.SignIn,
      PassflowEvent.Register,
      PassflowEvent.TwoFactorVerified,
      PassflowEvent.SignOut,
      PassflowEvent.Error,
    ]);
    return () => passflow.unsubscribe(subscriber);
  }, [passflow]);
};

/**
 * Sends a landing that owes its second factor to the 2FA screen.
 *
 * A federated sign-in on a non-PKCE app comes back to its redirect URL with
 * the 2FA token in the fragment and no tokens. Core adopts it as it is
 * constructed (`parseQueryParams`, on by default) and strips the fragment;
 * with that off, the token is adopted here through `handleTokensRedirect()`.
 *
 * The navigation runs one render after mount, not in the mount effect: the
 * flow's 2FA route registers itself in its own mount effect, which runs
 * before this one, and its state lands in the next render. Navigating at
 * mount would go to the unprefixed route. App-id discovery would hold the flow back
 * the same way, so a `#tfa_token=` landing on the hosted login never runs it: the
 * app comes from the token. That app goes onto the URL here, where the hosted login
 * reads it after a reload.
 *
 * A PKCE federated landing (`?code=&user_state=`) is taken here too, from an
 * effect: the instance is built during render, and StrictMode throws one away
 * without running its effects, so core must not take the landing in its
 * constructor. So is the landing of a hosted sign-in (`?code=&state=`,
 * started by `authRedirect()` in this tab), which core takes after the federated
 * one. Taking either can end in that same 2FA navigation; returned is how it
 * ended otherwise, and a refused landing is `'failed'`. `exchangeRef` is true
 * while the exchange runs: the provider then keeps the instance that took it.
 *
 * Under an OIDC parent the 2FA landing goes on even with a stored session: the
 * parent's sign-in is the one owing the factor.
 *
 * Tokens in the URL (`access_token=`) are taken from an effect for the same
 * reason, and only once the app id is known: core verifies them against it in
 * the background, and an instance with no app id would reject and strip them.
 * The outcome arrives as `SignIn` with source `tokens-in-url`, or as `Error`
 * with operation `tokens.from-url`, after which the sign-in form shows.
 *
 * `landingSettled` is false until the sign-in this page loaded with has ended and the page has moved where it leads.
 * While the provider asks for the sign-in itself (`gate`) nothing else is mounted before that, so every way out of a
 * landing sets it, and every move is in the app.
 *
 * On the hosted login page (`hostedSession`) core takes every landing in `completeFederatedLanding()`, `#tfa_token=`
 * included. That one call waits for the app id and for the flow's routes, because the second factor can be asked for
 * inside it. A page that judges the session itself gets the outcome through `setLanding` in place of the returned one.
 */
const useSecondFactorLanding = (
  landedWithTwoFactorToken: boolean,
  passflow: Passflow,
  navigate: NavigateFunction,
  twoFactorVerifyPath: string,
  appIdFromToken: string | undefined,
  takeTokensFromUrl: boolean,
  isDiscoveringAppId: boolean,
  parentChallengeId: string | undefined,
  appId: string | undefined,
  // Set on a page that judges the hosted session itself.
  landing: HostedLanding,
  setLanding: ((landing: HostedLanding) => void) | undefined,
  // Called when the server accepted the landing's sign-in, before anything it still owes.
  onAccepted: () => void,
  exchangeRef: { current: boolean },
  // This page loaded with something core takes as a landing.
  mayLand: boolean,
  gate: SignInGateState | undefined,
  // Until then the address of the 2FA screen is not known.
  areScreensKnown: boolean,
): {
  federatedLandingOutcome?: FederatedLandingOutcome;
  federatedLandingError?: string;
  clearLandingOutcome: () => void;
  signInReturnFailed: boolean;
  clearSignInReturn: () => void;
  landingSettled: boolean;
} => {
  const [isOver, setIsOver] = useState(!mayLand);
  // The instance core said no landing is for. One with no app id says so before the app id is known.
  const [leftBy, setLeftBy] = useState<Passflow>();
  const [pending, setPending] = useState(false);
  const [federatedLandingOutcome, setFederatedLandingOutcome] = useState<FederatedLandingOutcome>();
  const [federatedLandingError, setFederatedLandingError] = useState<string>();
  const clearLandingOutcome = useCallback(() => {
    setFederatedLandingOutcome(undefined);
    setFederatedLandingError(undefined);
  }, []);
  // A finished exchange, until the instance in use has been asked whether it is signed in.
  const [landedSignIn, setLandedSignIn] = useState<{ source: string; provider?: string; appId?: string }>();
  const [signInReturnFailed, setSignInReturnFailed] = useState(false);
  const clearSignInReturn = useCallback(() => {
    setSignInReturnFailed(false);
    clearLandingOutcome();
  }, [clearLandingOutcome]);

  const takenRef = useRef(false);
  const currentPassflowRef = useRef(passflow);
  currentPassflowRef.current = passflow;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  // A hosted sign-in returns to the app root; this takes the user on to the page it started on.
  // A fragment cannot travel through an app's `navigate`, so a page with one is loaded in full.
  const returnToStartPage = () => {
    const to = takeReturnPath();
    const { pathname, search, hash } = window.location;
    if (gate) {
      // Also when the page stays: a router made outside React read the return address, and must hear that it changed.
      gate.navigate({ to: to ?? pathname + search + hash, replace: true });
      return;
    }
    if (to === undefined || to === pathname + search + hash) return;
    const url = new URL(to, window.location.origin);
    if (url.hash) window.location.replace(to);
    else navigateRef.current({ to: url.pathname, search: url.search || undefined, replace: true, isPageAddress: true });
  };

  const hydrated = useHydrated();
  const isHosted = passflow.hostedSession !== undefined;
  const ready = !isHosted || (hydrated && !isDiscoveringAppId);

  // Per instance: under app-id discovery the first one has no app id
  // and leaves the landing to the next one. The ref makes StrictMode's replay a
  // no-op. No cleanup on purpose: settings can replace the hosted login page's
  // instance while its exchange runs, and the events still fire on the store of the
  // one that took the landing. The listener removes itself on its first outcome.
  useEffect(() => {
    if (!ready || takenRef.current || (setLanding && landing.kind !== 'pending')) return;
    // The app of the instance that takes the landing: the app id may change while its exchange runs.
    const landingAppId = appId;

    const subscriber: PassflowSubscriber = {
      onAuthChange: (eventType, payload) => {
        if (eventType === PassflowEvent.TwoFactorRequired) {
          passflow.unsubscribe(subscriber);
          exchangeRef.current = false;
          onAccepted();
          setPending(true);
        } else if (eventType === PassflowEvent.EmailVerificationRequired) {
          const challengeId = (payload as PassflowEventPayload[PassflowEvent.EmailVerificationRequired] | undefined)
            ?.challengeId;
          if (!challengeId) return;
          passflow.unsubscribe(subscriber);
          onAccepted();
          setLanding?.({ kind: 'email-code', challengeId });
        } else if (eventType === PassflowEvent.Error) {
          const operation = (payload as ErrorPayload | undefined)?.operation;
          // A `#tfa_token=` core could not read. Under a parent the sign-in form shows.
          const isBadToken = isHosted && operation === 'tokens.from-url';
          if (operation !== 'federated.redirect' && operation !== 'oidc.redirect' && !isBadToken) return;
          passflow.unsubscribe(subscriber);
          exchangeRef.current = false;
          if (setLanding) setLanding({ kind: 'failed' });
          else if (!isBadToken) {
            setFederatedLandingOutcome('failed');
            setFederatedLandingError(setupErrorMessageFrom((payload as ErrorPayload).originalError) ?? undefined);
          }
          // Core reports a refused hosted sign-in return only as this event: the provider shows it.
          if (operation === 'oidc.redirect') setSignInReturnFailed(true);
          setIsOver(true);
        } else if (eventType === PassflowEvent.SignIn) {
          const signIn = payload as PassflowEventPayload[PassflowEvent.SignIn] | undefined;
          if (signIn?.source !== 'federated-landing' && signIn?.source !== 'oidc-landing') return;
          passflow.unsubscribe(subscriber);
          exchangeRef.current = false;
          if (!isHosted) {
            setLandedSignIn({ source: signIn.source, provider: signIn.provider, appId: landingAppId });
            return;
          }
          if (signIn.provider) recordLastSignInMethod(landingAppId, lastSignInMethodOf(signIn.provider));
          onAccepted();
          if (setLanding) setLanding({ kind: 'signed-in' });
          else setFederatedLandingOutcome('signed-in');
        }
      },
    };

    passflow.subscribe(subscriber, [
      PassflowEvent.TwoFactorRequired,
      PassflowEvent.SignIn,
      PassflowEvent.Error,
      ...(isHosted ? [PassflowEvent.EmailVerificationRequired] : []),
    ]);
    exchangeRef.current = !isHosted;
    if (passflow.completeFederatedLanding()) {
      takenRef.current = true;
      return;
    }
    exchangeRef.current = false;
    passflow.unsubscribe(subscriber);
    setLeftBy(passflow);
    setLanding?.({ kind: 'none' });
  }, [passflow, ready]);

  // Runs once per landing, after the render that applied the settings the exchange held back, so it asks the instance
  // in use, and shows the app as signed in: a flow still on the page would send the user back to its sign-in. Not
  // derived in render: a later sign-out does not make the landing a failed one.
  useEffect(() => {
    if (!landedSignIn) return;
    const isHostedSignIn = landedSignIn.source === 'oidc-landing';
    const cameWithTokens = landedSignIn.source === 'tokens-in-url';
    if (!currentPassflowRef.current.isAuthenticated()) {
      setFederatedLandingOutcome('failed');
      if (isHostedSignIn) setSignInReturnFailed(true);
      setIsOver(true);
      return;
    }
    if (landedSignIn.provider) recordLastSignInMethod(landedSignIn.appId, lastSignInMethodOf(landedSignIn.provider));
    setFederatedLandingOutcome(cameWithTokens ? 'tokens-in-url' : 'signed-in');
    if (isHostedSignIn || cameWithTokens || gate) returnToStartPage();
    setIsOver(true);
  }, [landedSignIn]);

  // Same shape as the federated landing above: once, on the instance that has
  // the app id (or the last one, if discovery failed), with no cleanup.
  const tokensTakenRef = useRef(false);
  useEffect(() => {
    if (!takeTokensFromUrl || isDiscoveringAppId || tokensTakenRef.current) return;
    tokensTakenRef.current = true;

    const subscriber: PassflowSubscriber = {
      onAuthChange: (eventType, payload) => {
        if (eventType === PassflowEvent.Error) {
          if ((payload as ErrorPayload | undefined)?.operation !== 'tokens.from-url') return;
          passflow.unsubscribe(subscriber);
          setIsOver(true);
        } else if (eventType === PassflowEvent.SignIn) {
          const signIn = payload as PassflowEventPayload[PassflowEvent.SignIn] | undefined;
          if (signIn?.source !== 'tokens-in-url') return;
          passflow.unsubscribe(subscriber);
          const current = currentPassflowRef.current;
          if (current !== passflow && signIn.tokens) current.setTokens(signIn.tokens);
          setLandedSignIn({ source: signIn.source });
        }
      },
    };

    passflow.subscribe(subscriber, [PassflowEvent.SignIn, PassflowEvent.Error]);
    passflow.handleTokensRedirect();
  }, [passflow, takeTokensFromUrl, isDiscoveringAppId]);

  // Once, on mount — the landing is a property of the page load. A hydrated page waits for the render after
  // hydration: the flow mounts its routes only then, and the navigation must come one render after them.
  const landingTakenRef = useRef(false);
  useEffect(() => {
    if (!hydrated || landingTakenRef.current) return;
    landingTakenRef.current = true;
    if (!landedWithTwoFactorToken || isHosted) return;
    // A signed-in user owes no factor: a `#tfa_token=` link is not theirs to answer. Under an OIDC parent it is the
    // parent's sign-in that owes it.
    if (passflow.isAuthenticated() && !parentChallengeId) {
      setIsOver(true);
      return;
    }
    if (!passflow.isTwoFactorVerificationRequired()) passflow.handleTokensRedirect();
    if (passflow.isTwoFactorVerificationRequired()) setPending(true);
    else setIsOver(true);
  }, [hydrated]);

  useEffect(() => {
    if (!pending || !areScreensKnown) return;
    setPending(false);
    const search = new URLSearchParams(signInSearch(addressBarSearch.read()));
    if (appIdFromToken) search.set('appid', appIdFromToken);
    navigate({ to: twoFactorVerifyPath, search: search.toString() || undefined, replace: true });
    setIsOver(true);
  }, [pending, areScreensKnown, navigate, twoFactorVerifyPath, appIdFromToken]);

  const isNoLanding = leftBy === passflow && !isDiscoveringAppId && !landedWithTwoFactorToken && !takeTokensFromUrl;
  const landingSettled = isOver || isNoLanding;
  return {
    federatedLandingOutcome,
    federatedLandingError,
    clearLandingOutcome,
    signInReturnFailed,
    clearSignInReturn,
    landingSettled,
  };
};

/** Reads the hosted page's settings while no screen is there to do it: they carry its theme. An app's own page reads none. */
const AppSettingsReader: FC = () => {
  useAppSettings();
  return null;
};

export const OIDCExchangeContext = React.createContext<OIDCExchangeContextValue>({
  exchangeState: 'idle',
});

export const PassflowProvider: FC<PassflowProviderProps> = ({
  children,
  navigate: initialNavigate,
  router = 'default',
  backend,
  upgrade,
  twoFactorVerifyPath,
  googleNative,
  signInRequired = true,
  screens,
  theme,
  pathPrefix,
  redirectUrl,
  relyingPartyId,
  // `backend` and `upgrade` are destructured out on purpose: they are
  // interception policy, not client-wide configuration, and §13.5 keeps them
  // off `PassflowConfig` — which is what `config` is spread into below.
  // `googleNative` is too: core knows only `federatedSignInMode`. The props of the screens and the look are the provider's own.
  ...config
}) => {
  // Read before core is constructed: core adopts `#tfa_token=` and strips it.
  const [appIdFromToken] = useState(() => (config.appId ? undefined : twoFactorTokenAppId(config.url)));

  // If appId is not provided, set isDiscoveringAppId to true to signal
  // that auto-discovery should happen (prevents showing error before discovery)
  const needsDiscovery = !config.appId && !appIdFromToken;

  const [state, dispatch] = useReducer(passflowReducer, {
    ...initialState,
    ...config,
    appId: config.appId || appIdFromToken,
    scopes: startScopes(config.scopes, config.handOff),
    isDiscoveringAppId: needsDiscovery,
  });

  // A new `appId` prop is another app: the instance below is rebuilt for it and reads only that app's tokens.
  // Everything the old app's settings wrote goes back to the props or the initial state, so the new app's settings
  // are fetched and fill it again.
  const appIdPropRef = useRef(config.appId);
  const [mountHandOff] = useState(config.handOff);
  useEffect(() => {
    if (!config.appId || config.appId === appIdPropRef.current) return;
    appIdPropRef.current = config.appId;
    dispatch({
      type: 'SET_PASSFLOW_STATE',
      payload: {
        appId: config.appId,
        appSettings: initialState.appSettings,
        passwordPolicy: initialState.passwordPolicy,
        isLoadingSettings: initialState.isLoadingSettings,
        hasSettingsError: initialState.hasSettingsError,
        settingsErrorMessage: initialState.settingsErrorMessage,
        scopes: startScopes(config.scopes, mountHandOff),
        createTenantForNewUser: config.createTenantForNewUser,
        handOff: mountHandOff,
      },
    });
  }, [config.appId]);

  // Read once, at mount, like every other prop that seeds the reducer.
  const [fixedConfig] = useState<PassflowConfig>(() => ({
    keyStoragePrefix: config.keyStoragePrefix,
    tokenExchange: config.tokenExchange,
    platform: config.platform ?? createWebPlatform(),
    refreshCoordination: config.refreshCoordination,
    refreshStrikes: config.refreshStrikes,
    antiBotWorkerUrl: config.antiBotWorkerUrl,
    deviceKey: config.deviceKey,
    hostedSession: config.hostedSession,
    federatedSignInMode: config.federatedSignInMode ?? (googleNative === false ? 'redirect' : undefined),
  }));
  const isHosted = fixedConfig.hostedSession === true;

  // Read before core is constructed: core adopts `#tfa_token=` and strips it.
  const [landedWithTwoFactorToken] = useState(urlCarriesTwoFactorToken);
  // The hosted login page takes no tokens from its URL.
  const [landedWithAccessToken] = useState(() => !isHosted && urlCarriesAccessToken());
  // Read before core is constructed: core takes `?code=` and strips it.
  const [landedWithCode] = useState(urlCarriesCode);
  const [landedWithEmailChallenge] = useState(() => isHosted && urlCarriesEmailChallenge());
  const [arrival] = useState(readArrival);
  // This page loaded as a sign-in landing; fixed for the life of the provider.
  const landed = landedWithTwoFactorToken || landedWithAccessToken || landedWithCode || landedWithEmailChallenge;
  // For the provider's own sign-in only a return this tab waits for counts: any other code is the app's.
  const [landedWithOwnReturn] = useState(urlCarriesOwnReturn);
  const mayLand = landedWithTwoFactorToken || landedWithAccessToken || landedWithOwnReturn;
  const takeTokensFromUrl = landedWithAccessToken && config.parseQueryParams !== false;

  // OIDC AuthFlow integration: the interceptor injects
  // parent_challenge_id on outbound auth POSTs + follows
  // server-returned redirect_url; the exchange-on-mount probe decides
  // whether to render login form vs auto-exchange. See ADR-2.
  const parentChallengeId = useMemo(() => readParentChallengeIdFromURL() ?? bootParentChallengeId, []);
  const underParent = parentChallengeId !== undefined;
  // The hosted login page judges its own session, except for a parent's sign-in and on the device page.
  const [judgesSession] = useState(() => isHosted && !underParent && !isDeviceVerificationURL());
  const [landing, setLanding] = useState<HostedLanding>(() => ({
    kind:
      judgesSession &&
      (landedWithCode || landedWithTwoFactorToken || landedWithEmailChallenge) &&
      !new URLSearchParams(addressBarSearch.read()).get('error')
        ? 'pending'
        : 'none',
  }));
  const clearLanding = useCallback(() => setLanding({ kind: 'none' }), []);
  // A parent's answer the interceptor could not follow: the page says so in place of whatever was showing.
  const [answerRefused, setAnswerRefused] = useState(false);
  const refuseAnswer = useCallback(() => setAnswerRefused(true), []);
  const appIdRef = useRef<string | undefined>(state.appId);
  appIdRef.current = state.appId;
  // Assigned below in every render, before any effect reads it.
  const passflowRef = useRef<Passflow | undefined>(undefined);
  const currentPassflow = useCallback(() => passflowRef.current as Passflow, []);
  useOIDCInterceptor(parentChallengeId, refuseAnswer, appIdRef, currentPassflow);
  const { exchangeState, parentMeta, refusedId, stepUpFailure } = useSessionExchangeOnMount(
    parentChallengeId,
    landedWithTwoFactorToken,
    currentPassflow,
    state.appId,
    () => resolveScreens(screens, pathPrefix),
    state.isDiscoveringAppId === true,
  );

  usePageTheme(theme, state.appSettings?.login_app_theme);

  // The fields core reads. While the step-up dialog is open they stay as they were: the dialog is the current
  // instance's hosted step-up, and replacing the instance would cancel it. What arrived meanwhile, such as the app's
  // settings, applies once the dialog closes. They also stay while a landing's exchange runs: an instance built before
  // the sign-in ended would not know its session. On the hosted login page they stay while a second factor is owed too:
  // core keeps that step in the memory of one instance.
  const liveInstanceConfig = {
    url: state.url,
    appId: state.appId,
    scopes: state.scopes,
    createTenantForNewUser: state.createTenantForNewUser,
    parseQueryParams: state.parseQueryParams,
  };
  const instanceConfigRef = useRef(liveInstanceConfig);
  const owesStep =
    isHosted &&
    ((landing.kind === 'pending' && instanceConfigRef.current.appId !== undefined) ||
      passflowRef.current?.isTwoFactorVerificationRequired());
  const landingExchangeRef = useRef(false);
  if (exchangeState !== 'upgrade_required' && !owesStep && !landingExchangeRef.current) {
    instanceConfigRef.current = liveInstanceConfig;
  }
  const instanceConfig = instanceConfigRef.current;

  // Rebuilt only when a field core reads changes. Settings arriving, discovery ending or an equal scopes array keep
  // the instance, and with it core's cached settings read.
  const scopesKey = instanceConfig.scopes?.join(' ');
  // The instance gets the function that answers anti-bot token requests before anything can send one: the widgets
  // the screens mount answer them, on every app. It also gets the function that gives the browser risk providers'
  // ids. A function the host app sets on the instance later replaces either.
  const passflow = useMemo(() => {
    const instance = new Passflow({
      ...fixedConfig,
      ...instanceConfig,
      parseQueryParams: landedWithAccessToken ? false : instanceConfig.parseQueryParams,
      deferFederatedLanding: true,
    });
    instance.setAntiBotTokenProvider(antiBotHostFor(instance).tokenFor);
    // core asks it only for the risk providers the app's settings list, so an app with none loads no vendor agent.
    instance.setRiskIdProvider(riskIdFor);
    // Here and not in an effect: it comes before every subscriber of the app, which may start a sign-in on this event.
    // The hosted login page starts no sign-in of its own.
    const onAuthChange: PassflowSubscriber['onAuthChange'] = (_, payload) => {
      if (!instance.hostedSession && (payload as SessionEventPayload)?.origin === 'this-tab') rememberSignOut(instance.appId);
    };
    instance.subscribe({ onAuthChange }, [PassflowEvent.SignOut]);
    return instance;
  }, [
    fixedConfig,
    instanceConfig.url,
    instanceConfig.appId,
    scopesKey,
    instanceConfig.createTenantForNewUser,
    instanceConfig.parseQueryParams,
    landedWithAccessToken,
  ]);
  passflowRef.current = passflow;
  useDisposeOnReplace(passflow);
  // The hosted login page is the sign-in itself.
  const isGateOn = !isHosted && (signInRequired || screens !== undefined);
  const isBff = fixedConfig.tokenExchange?.enabled === true;
  // With public pages, a list in code is the whole list. A page that opened with a link or a request takes the server's too.
  const readsServer =
    isGateOn &&
    (signInRequired ||
      !Object.values(screens ?? {}).some(Boolean) ||
      (arrival.address !== null && bringsLink(arrival.address.search, new URL(arrival.href).hash)));
  const server = useServerScreens(readsServer, passflow, state.appId, state.isDiscoveringAppId === true, isBff);
  const resolvedScreens = resolveScreens(screens, pathPrefix, server.screens, server.screens && window.location.origin);
  const gate = useSignInGate({
    isOn: isGateOn,
    isRequired: signInRequired,
    screens: resolvedScreens,
    passflow,
    arrival,
    landed: mayLand,
    redirectUrl,
    relyingPartyId,
  });
  // A ref, not state: a navigation registered in an effect is in use at once, before any later effect navigates.
  const currentNavigateRef = useRef<NavigateFunction>(initialNavigate || gate?.navigate || defaultNavigate);
  const navigate = useCallback<NavigateFunction>((options) => currentNavigateRef.current(options), []);
  const hosted = useHostedPage({ enabled: isHosted, reads: judgesSession, passflow, landing, clearLanding });

  // Once a screen has read the app's settings, the risk agents they list start loading, so the first sign-in does not
  // wait for them. Without settings the first sign-in loads them itself: core passes their public values each time.
  const attackProtection = state.appSettings?.attack_protection;
  useEffect(() => warmRiskAgents(attackProtection), [attackProtection]);

  // Auto-discover appId from /settings endpoint if not provided
  const discoveryAttemptedRef = useRef(false);
  useEffect(() => {
    if (needsDiscovery && !discoveryAttemptedRef.current && state.isDiscoveringAppId) {
      discoveryAttemptedRef.current = true;

      const discoverAppId = async () => {
        // Try relative path first (works with dev server proxy and same-origin production)
        // Then fall back to absolute URL if configured
        const urlsToTry = ['/settings'];
        if (config.url) {
          urlsToTry.push(`${config.url}/settings`);
        }

        for (const url of urlsToTry) {
          try {
            const response = await fetch(url);
            if (response.ok) {
              const settings = await response.json();
              const discoveredAppId = settings.login_app?.app_id || settings.appId;

              if (discoveredAppId) {
                passflow.setAppId(discoveredAppId);
                // Only what discovery found: a field it did not find keeps whatever is in the state now.
                const discovered: Partial<PassflowState> = { appId: discoveredAppId, isDiscoveringAppId: false };
                // The first non-empty list: an empty nested list does not hide a filled flat one.
                const scopes = [settings.login_app?.scopes, settings.scopes].find((list) => list?.length);
                // Under a hand-off the sign-in scopes follow the hand-off scopes rule, applied by the reducer.
                if (state.handOff) dispatch({ type: 'SET_FOUND_SCOPES', found: scopes });
                // Scopes the app passed are never replaced by discovery; an empty list is no scopes.
                else if (!state.scopes && scopes?.length) discovered.scopes = scopes;
                const createTenant = settings.login_app?.create_tenant_for_new_user ?? settings.createTenantForNewUser;
                if (createTenant !== undefined) discovered.createTenantForNewUser = createTenant;
                dispatch({ type: 'SET_PASSFLOW_STATE', payload: discovered });
                return;
              }
            }
          } catch (error) {}
        }

        // All URLs failed
        console.warn('Failed to discover appId from /settings');
        dispatch({ type: 'SET_PASSFLOW_STATE', payload: { isDiscoveringAppId: false } });
      };

      void discoverAppId();
    }
  }, [needsDiscovery, state.isDiscoveringAppId, config.url, passflow]);

  // The form may prompt by itself only when the parent's metadata was read and does not ask for `prompt=none`.
  const parentAllowsPrompt = parentMeta !== undefined && !parentMeta.oidc_prompt_none;
  const oidcParent: OIDCParentState =
    parentChallengeId === undefined
      ? 'none'
      : exchangeState !== 'fallback_to_login'
        ? 'deciding'
        : parentAllowsPrompt
          ? 'sign-in-form'
          : 'form-only';
  const passflowValue = useMemo(
    () => ({ state, dispatch, passflow, landed, oidcParent, hosted }),
    [state, passflow, landed, oidcParent, hosted],
  );

  // A sign-in method the server noted in a cookie becomes this browser's record, and the cookie is expired.
  useEffect(() => {
    adoptServerLastSignInMethod(state.appId);
  }, [state.appId]);

  const handleSetNavigate = useCallback(
    (newNavigate: NavigateFunction | null) => {
      currentNavigateRef.current = newNavigate || gate?.navigate || defaultNavigate;
    },
    [gate?.navigate],
  );

  const [flowTwoFactorVerifyPath, setFlowTwoFactorVerifyPath] = useState<string | null>(null);
  const resolvedTwoFactorVerifyPath =
    flowTwoFactorVerifyPath ?? twoFactorVerifyPath ?? gate?.twoFactorVerifyPath ?? routes.two_factor_verify.path;
  const [flowSignInPath, setFlowSignInPath] = useState<string | null>(null);
  const signInPath = flowSignInPath ?? gate?.signInPath ?? routes.signin.path;
  useLastSignInRecorder(passflow, appIdRef);
  const keepInvitationReturn = () => {
    if (!hosted) return;
    hosted.issuedAddress.current = hosted.invitationReturn.current;
    hosted.invitationReturn.current = undefined;
  };

  const landingState = useSecondFactorLanding(
    landedWithTwoFactorToken,
    passflow,
    gate?.navigate ?? navigate,
    resolvedTwoFactorVerifyPath,
    appIdFromToken,
    takeTokensFromUrl,
    state.isDiscoveringAppId === true,
    parentChallengeId,
    state.appId,
    landing,
    judgesSession ? setLanding : undefined,
    keepInvitationReturn,
    landingExchangeRef,
    mayLand,
    gate,
    server.isKnown,
  );
  const {
    federatedLandingOutcome,
    federatedLandingError,
    clearLandingOutcome,
    signInReturnFailed,
    clearSignInReturn,
    landingSettled,
  } = landingState;

  const navigationValue = useMemo(
    () => ({
      navigate,
      setNavigate: handleSetNavigate,
      router,
      twoFactorVerifyPath: resolvedTwoFactorVerifyPath,
      setTwoFactorVerifyPath: setFlowTwoFactorVerifyPath,
      signInPath,
      setSignInPath: setFlowSignInPath,
      federatedLandingOutcome,
      federatedLandingError,
      clearLandingOutcome,
      gate: gate?.context,
    }),
    [
      navigate,
      handleSetNavigate,
      router,
      resolvedTwoFactorVerifyPath,
      signInPath,
      federatedLandingOutcome,
      federatedLandingError,
      clearLandingOutcome,
      gate?.context,
    ],
  );

  const oidcExchangeValue = useMemo<OIDCExchangeContextValue>(
    () => ({ parentChallengeId, parentMeta, exchangeState }),
    [parentChallengeId, parentMeta, exchangeState],
  );

  // The step-up dialog is always installed, and a boolean `upgrade` is not read. In token-exchange (BFF) mode it steps
  // up through the hosted sign-in instead of committing here.
  //
  // Under a parent challenge (the hosted login) it goes through `passflow.hostedUpgrade`: the exchange-on-mount probe
  // steps the hosted session up through that facade. The facade is chosen once, from mount, and the global fetch is
  // never patched there — the exchange reads its own 403.
  const upgradeOptions = useMemo<PassflowUpgradeOptions>(
    () => (typeof upgrade === 'object' && upgrade !== null ? upgrade : {}),
    [upgrade],
  );
  // An app that passes a boolean gets the dialog either way, so development says so once.
  const upgradeIsBoolean = typeof upgrade === 'boolean';
  useEffect(() => {
    if (!upgradeIsBoolean || booleanUpgradeWarned) return;
    if (typeof process !== 'undefined' && process.env.NODE_ENV === 'production') return;
    booleanUpgradeWarned = true;
    console.warn(
      '[passflow] `upgrade={true}` and `upgrade={false}` are deprecated and ignored: the step-up dialog is always on. Remove the prop, or pass an options object to configure the dialog.',
    );
  }, [upgradeIsBoolean]);
  // A step-up only a fresh sign-in can meet: the app's own sign-in route when a mounted flow registered one, else
  // `UpgradeProvider` starts the hosted login. The hosted login page itself shows its sign-in form from the exchange instead, and for its own
  // session loads that form anew, to come back to this page. The invitation, if any, is in this page's address.
  const signInForStepUp = useCallback(() => {
    if (passflow.hostedSession) {
      const search = new URLSearchParams(leaveSearch(addressBarSearch.read()));
      search.delete('invite_token');
      search.set('redirectto', window.location.href);
      window.location.assign(`${flowSignInPath ?? routes.signin.path}?${search}`);
    } else if (flowSignInPath) navigate({ to: flowSignInPath });
  }, [flowSignInPath, navigate, passflow]);
  const ownSignIn = gate?.signInAndReturn ?? (isHosted || flowSignInPath ? signInForStepUp : undefined);
  const askForSignIn = upgradeOptions.onSignInRequired ?? ownSignIn;
  const signInHold = hosted?.signInHold;
  // The sign-in form is already there, and may be in use.
  const askForSignInElsewhere = useCallback(() => {
    if (signInHold?.current) return;
    if (!isSignInPage(window.location.href, flowSignInPath ?? routes.signin.path)) askForSignIn?.();
  }, [flowSignInPath, askForSignIn, signInHold]);

  // Render the continuing status while the exchange is in flight or the
  // step-up dialog is open over it. Once it resolves (either via navigation
  // or by falling through), children mount as normal.
  // Hydration renders what the server rendered, which does not know the address.
  const hydrated = useHydrated();
  const showContinuing = hydrated && (exchangeState === 'exchanging' || exchangeState === 'upgrade_required');
  // While the exchange runs no form is mounted, so this is where a check the server asks of it draws. The app's
  // settings are not needed: only a check the server names and the built-in status can appear here. Under
  // `prompt=none` only the built-in status shows; a widget would ask the user for something.
  const exchangeAntiBot = useAntiBotFor(passflow, null);
  const continuingAntiBot =
    parentMeta?.oidc_prompt_none && exchangeAntiBot?.provider !== 'builtin' ? undefined : exchangeAntiBot;
  // After a refused return from the hosted page. The page the user asked for stays remembered.
  const signInAfterReturn = async () => {
    if (!gate) return startHostedSignIn(passflow);
    if (resolvedScreens.flows.signIn.kind !== 'redirect') clearSignInReturn();
    return gate.signIn();
  };
  // While the provider asks for the sign-in, its own screens are pages over the whole window.
  const page = (screen: ReactNode) => (gate ? <WindowCover>{screen}</WindowCover> : screen);
  return (
    <ThemeContext.Provider value={theme}>
      <PassflowContext.Provider value={passflowValue}>
        <NavigationContext.Provider value={navigationValue}>
          <OIDCExchangeContext.Provider value={oidcExchangeValue}>
            <AuthProvider>
              {/* Mounted outside the exchange branch so a state change does not
                tear down and reinstall the upgrade interceptors. */}
              <UpgradeProvider
                {...upgradeOptions}
                facade={underParent ? passflow.hostedUpgrade : undefined}
                interceptFetch={underParent ? false : upgradeOptions.interceptFetch}
                onSignInRequired={isHosted ? askForSignInElsewhere : upgradeOptions.onSignInRequired}
                signIn={ownSignIn}
                failures={underParent ? 'caller' : 'dialog'}
                backend={backend}
              >
                {signInReturnFailed ? (
                  page(<HostedSignIn start={signInAfterReturn} initial='failed' />)
                ) : answerRefused ? (
                  page(<AnswerRefused />)
                ) : (exchangeState === 'unsatisfiable' || exchangeState === 'rate_limited') && stepUpFailure ? (
                  page(<StepUpFailed message={stepUpFailure} testId={`exchange-${exchangeState.replace('_', '-')}`} />)
                ) : exchangeState === 'request_over' && refusedId ? (
                  page(
                    <RequestOver
                      refusedId={refusedId}
                      meta={parentMeta}
                      home={server.isLate ? undefined : gate?.home}
                      isHomeKnown={server.isKnown}
                    />,
                  )
                ) : showContinuing ? (
                  page(
                    <>
                      {isHosted && <AppSettingsReader />}
                      <ContinuingStatus appName={parentMeta?.app_name} antiBot={continuingAntiBot} />
                    </>,
                  )
                ) : gate ? (
                  <SignInGate
                    gate={gate}
                    screens={resolvedScreens}
                    areScreensKnown={server.isKnown}
                    areScreensLate={server.isLate}
                    canStartSignIn={server.canStartSignIn}
                    isDiscoveringAppId={state.isDiscoveringAppId === true}
                    landingSettled={landingSettled}
                  >
                    {children}
                  </SignInGate>
                ) : (
                  children
                )}
              </UpgradeProvider>
            </AuthProvider>
          </OIDCExchangeContext.Provider>
        </NavigationContext.Provider>
      </PassflowContext.Provider>
    </ThemeContext.Provider>
  );
};
