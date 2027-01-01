/**
 * `UpgradeProvider` — the React side of the assurance-upgrade flow (§8.3).
 *
 * It owns the controller (through `passflow.upgrade`, or the `facade` it is
 * given), bridges the
 * promise-returning `UpgradePromptHandler` to React state, and mounts the
 * dialog from `src/components/ui/upgrade-dialog`. It selects a state and maps
 * domain data onto that component's props; it renders no UI of its own and
 * styles nothing, per the project's component-library boundary.
 *
 * Three properties fall out of the shipped controller, and they are why this
 * is small:
 *
 * 1. **The wrong-code loop needs no plumbing.** The controller catches the
 *    recoverable failure, sets `previousError` and calls `prompt()` again, so
 *    the provider simply receives a new request and the dialog re-renders with
 *    the error, still open.
 * 2. **Attempt budgeting needs no plumbing.** `maxAttempts` bounds the loop in
 *    the controller and then fails the flight, which arrives here as the
 *    `exhausted` terminal state.
 * 3. **Passkey has no code field.** `factors[i].input === 'none'` submits with
 *    no code and the dialog shows `working` while the platform authenticator
 *    runs.
 *
 * **The anti-leak rule is the single most important line in this file.** On
 * unmount, on teardown and on a session change, the pending prompt is resolved
 * `{ type: 'cancel' }`. A dangling `resolve` is an Observer leak wearing a
 * promise: the controller awaits forever, the elevation never settles, and
 * every request that joined the single flight hangs.
 *
 * **The session-change reset.** A challenge is server-bound to the session, so
 * an abandoned flight must never elevate a NEW session. The core discards its
 * controller on `SignIn` / `SignOut`; this provider discards its view of it in
 * the same breath (and on `SessionExpired`), and the waiter that was mid-flight settles as
 * `session changed`, which the hook reports as `idle` — nothing that did not
 * happen is reported as though it had. The hosted step-up
 * (`passflow.hostedUpgrade`) is bound to the hosted session cookie instead, so
 * the instance's `SignIn` / `SignOut` leave its prompt open. On the hosted login
 * page (`hostedSession`) the reset follows that cookie session: it runs when the
 * session ends or belongs to another person, and `elevate` rejects with
 * `UpgradeSessionChangedError`.
 *
 * **Only factors the user holds are offered.** A challenge from the app's own
 * API carries no factor list, and core then offers every factor it can
 * complete. The provider narrows that list to the Passflow server's answer of
 * `GET /v2/user/2fa/methods?purpose=upgrade`, read once per flight: a user who
 * holds nothing that reaches the level sees `no-factor`, and a failed read ends
 * the step-up with a message to try again later. A Passflow server that does
 * not answer with levels, or has no such route (404), leaves the list as core
 * offers it.
 *
 * **Token-exchange (BFF) mode steps up on the hosted sign-in.** The page holds
 * no tokens, so the dialog asks the user to continue there, with the
 * challenge's level and age. The user repeats the action after coming back;
 * nothing is replayed. A redirect that cannot start shows `unavailable`.
 */

import {
  type AssuranceBar,
  PassflowEvent,
  type PassflowSubscriber,
  type RegisteredTwoFactorMethod,
  type ReplayPolicy,
  requiredAcrLevel,
  type Token,
  TokenDeliveryMode,
  type UpgradeChallenge,
  type UpgradeCodeSent,
  type UpgradeDiagnosticSink,
  type UpgradeFacade,
  type UpgradeFactor,
  type UpgradeFactorType,
  type UpgradeFlightSummary,
  UpgradeInsufficientError,
  type UpgradePromptHandler,
  type UpgradePromptResult,
  type UpgradeReplayInfo,
  UpgradeSessionChangedError,
  UpgradeSignInRequiredError,
  UpgradeUnavailableError,
  type Waiter,
} from '@passflow/core';
import {
  type FC,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  UpgradeDialogCodeSent,
  UpgradeDialogLabels,
  UpgradeDialogOutcome,
  UpgradeDialogProps,
} from '@/components/ui/upgrade-dialog';
import {
  dialogOutcomeFromError,
  loginNotEnoughMessage,
  readAssuranceBar,
  toDialogState,
  UpgradeDialog,
  upgradeResendErrorMessage,
} from '@/components/ui/upgrade-dialog';
import { NavigationContext } from '@/context/navigation-context';
import {
  UpgradeContext,
  type UpgradeContextValue,
  type UpgradeElevateOptions,
  type UpgradeErrorStatusKind,
  type UpgradeHookState,
  type UpgradePromptView,
  type UpgradeSettledState,
} from '@/context/upgrade-context';
import { useIsomorphicLayoutEffect } from '@/hooks/use-isomorphic-layout-effect';
import { usePassflow } from '@/hooks/use-passflow';
import { isPushEnrolmentUrl } from '@/push/api-enrolment';
import { startHostedSignIn } from '@/utils/hosted-sign-in';
import { hasCookieSessionEnded } from '@/utils/session-ended';
import { registerUpgradeAuthInstance, upgradeAuthInstance } from '@/utils/upgrade-auth';
import { sessionChangeOf } from '@/utils/upgrade-failure';
import { heldUpgradeFactors, isMethodsReadUnsupported, UpgradeFactorsUnavailableError } from '@/utils/upgrade-held-factors';
import { startStepUpRedirect, stepsUpByRedirect, UpgradeRedirectFailedError } from '@/utils/upgrade-redirect';

export type UpgradeProviderProps = {
  children?: ReactNode;
  /** Default `true`. `false` installs nothing and leaves the hook inert. */
  enabled?: boolean;
  /**
   * The upgrade facade to install and elevate through. Defaults to
   * `passflow.upgrade`. The hosted login passes `passflow.hostedUpgrade`, which
   * proves factors against the hosted session cookie instead of stored tokens.
   */
  facade?: UpgradeFacade;
  /**
   * Where the customer's own API is — domain 2 (§13.5). Nothing outside this
   * and Passflow's own API is ever observed, and there is no allow-all opt-in.
   */
  backend?: string | string[];
  /**
   * Patches `globalThis.fetch` through the core's registry. **Off by default**,
   * and a different decision from enabling the UI: one prop for both would
   * bundle "show me the verification prompt" with "patch the global", and only
   * the second has the blast radius.
   */
  interceptFetch?: boolean;
  /** Requires the RFC 9470 channel. The body is then never read for a challenge. */
  requireChallengeChannel?: 'header';
  /** NARROWING ONLY: `false` excludes an admitted URL; `true` cannot widen. */
  shouldIntercept?: (url: string) => boolean;
  replay?: ReplayPolicy;
  /** The fetch surface's only cancellation option. Default `'resolve-original'`. */
  onCancel?: 'resolve-original' | 'reject';
  onUpgradeDiagnostic?: UpgradeDiagnosticSink;
  factors?: readonly UpgradeFactor[];
  maxAttempts?: number;
  relyingPartyId?: string;
  /** Per-factor wording for the dialog. */
  labels?: UpgradeDialogLabels;
  title?: string;
  /**
   * Where a step-up that only a fresh sign-in can meet sends the user, and the "Sign in again" action of an
   * insufficient one. Called once, with the dialog closed; nothing is retried. Default:
   * `startHostedSignIn(passflow, { maxAge: 0 })`; when it cannot start, the dialog says so. `PassflowProvider` opens the
   * app's own sign-in first, if there is one, but not for a page with no refresh token whose challenge names a level:
   * that goes to the hosted sign-in, which asks for the level. Without a refresh token, a login that has just been made
   * and was not enough is not followed by another one at once: the dialog says what helps, and its "Sign in again" calls this.
   */
  onSignInRequired?: () => void;
  /**
   * The app's own sign-in, which `PassflowProvider` opens in place of the default of `onSignInRequired`. It cannot ask
   * for a level, so a page with no refresh token starts the hosted sign-in when the challenge names one.
   */
  signIn?: () => void;
  /**
   * Token-exchange (BFF) mode: where the hosted step-up sends the browser back. It must be one of the app's registered
   * redirect URLs, on this page's origin. Default: where the hosted sign-in lands, `${origin}/`, and the page the user was on is opened again
   * after it. Set it when the app is served under a sub-path, such as `${origin}/app/`.
   */
  stepUpRedirectUrl?: string;
  /**
   * Who shows how a failed step-up ended. `'dialog'` (default): the dialog's own panels, and sign-in required calls
   * `onSignInRequired`. `'caller'`: the dialog closes and the caller of `elevate` shows it from the rejection, as the
   * hosted login page does.
   */
  failures?: 'dialog' | 'caller';
  /**
   * FR5's render-prop override. It receives the **exact** props the built-in
   * dialog would render — a typed, constrained override with no `className` or
   * `style` leak.
   *
   * It carries the same obligations as the built-in dialog, the selection
   * signal included: the `challenge` state's `onSelectFactor` must be called
   * when the user picks a factor, because that is the only thing that reports
   * §13.2's selection boundary to the controller. An override that never calls
   * it leaves the controller `collecting` for the whole ceremony, so a late
   * join re-ranks mid-entry — degraded, not silent.
   */
  renderDialog?: (props: UpgradeDialogProps) => ReactElement | null;
};

type PendingPrompt = { resolve: (result: UpgradePromptResult) => void; reject: (error: unknown) => void } | undefined;

type PromptRequest = Parameters<UpgradePromptHandler>[0];

/** §13.3's settlement table, hook column, for a flight that produced no proof. */
const errorStateOf = (error: Error): UpgradeSettledState => {
  switch (dialogOutcomeFromError(error)) {
    case 'cancelled':
    case 'session-changed':
      // Cancellation is not a status (§13.3): it is `elevate()` resolving null.
      return { status: 'idle' };
    case 'insufficient':
      return {
        status: 'insufficient',
        // One the prompt reported is the `cause` of a cancellation.
        obtained: readAssuranceBar(((error.cause ?? error) as { obtained?: unknown }).obtained) ?? {},
        required: readAssuranceBar(((error.cause ?? error) as { required?: unknown }).required) ?? {},
      };
    case 'exhausted':
      return { status: 'error', kind: 'exhausted', error };
    case 'unsatisfiable':
      return { status: 'error', kind: 'unsatisfiable', error };
    case 'unavailable':
      return { status: 'error', kind: 'unavailable', error };
    case 'rate-limited':
      return { status: 'error', kind: 'rate_limited', error };
    case 'sign-in-required':
      return { status: 'error', kind: 'sign_in_required', error };
    default:
      return { status: 'error', kind: 'transport' satisfies UpgradeErrorStatusKind, error };
  }
};

const summaryError = (summary: UpgradeFlightSummary): Error =>
  summary.error ??
  (summary.proof.status === 'failed' ? summary.proof.reason : undefined) ??
  new Error('The verification flight failed without reporting a reason.');

/**
 * The verification passed, and a request repeated after it failed for a reason of its own. The request's caller has that
 * error, so nothing is shown here.
 */
const onlyRepeatFailed = (summary: UpgradeFlightSummary): boolean =>
  summary.terminal === 'failed' && summary.proof.status === 'proven';

/** One terminal state per flight, taken from the controller's summary (§13.4). */
const summaryToState = (summary: UpgradeFlightSummary): UpgradeSettledState => {
  if (summary.terminal === 'success') return { status: 'success' };
  if (onlyRepeatFailed(summary)) return { status: 'idle' };
  if (summary.terminal === 'insufficient') {
    return {
      status: 'insufficient',
      obtained: summary.insufficient?.obtained ?? {},
      required: summary.insufficient?.required ?? {},
    };
  }
  return errorStateOf(summaryError(summary));
};

const summaryToOutcome = (summary: UpgradeFlightSummary): UpgradeDialogOutcome => {
  if (summary.terminal === 'success') return { kind: 'elevated' };
  if (summary.terminal === 'insufficient') {
    return {
      kind: 'insufficient',
      obtained: summary.insufficient?.obtained ?? {},
      required: summary.insufficient?.required ?? {},
    };
  }
  return { kind: 'failed', error: summaryError(summary) };
};

/** Core's own rule for a factor whose code the server sends: it is prepared, and its answer is typed. */
const sendsCode = (factor: UpgradeFactor): boolean => factor.requiresPrepare && factor.input === 'code';

/** The first code reads as sent; a code that took the place of one already held reads as new. */
const codeStateOf = (sent: UpgradeCodeSent): UpgradeDialogCodeSent => ({
  factor: sent.factor,
  sentTo: sent.codeSentTo,
  digits: sent.codeDigits,
  phase: sent.resent ? 'resent' : 'sent',
});

const asError = (value: unknown): Error => (value instanceof Error ? value : new Error(String(value)));

const statedBar = (options?: UpgradeElevateOptions): AssuranceBar | undefined => {
  if (options === undefined) return undefined;
  const bar = readAssuranceBar({
    acrValues: options.acrValues,
    level: requiredAcrLevel(options.acrValues),
    maxAge: options.maxAge,
  });
  return bar;
};

/**
 * The imperative seam's challenge. A caller asking for a bar states it here;
 * the parsing of `acrValues` is the core's `requiredAcrLevel`, never a second
 * reading of the ACR list.
 */
const imperativeChallenge = (options?: UpgradeElevateOptions): UpgradeChallenge => ({
  acrValues: options?.acrValues,
  requiredLevel: requiredAcrLevel(options?.acrValues),
  maxAge: options?.maxAge,
  status: 403,
  channels: [],
});

/**
 * Value identity for `factors`, so a fresh array literal with the same factors
 * does not tear down and reinstall the interceptors (H13).
 *
 * The factor TYPE is the identity: everything else on an `UpgradeFactor` is the
 * `assert` implementation, and the registry is keyed by type. A caller who
 * swaps one type's implementation for another keeps the installed one until the
 * type list itself changes — the same trade the `backend` join already makes,
 * and the alternative is an unconditional reinstall on every render.
 */
const factorsSignature = (factors?: readonly UpgradeFactor[]): string =>
  factors === undefined ? '\u0000default' : factors.map((factor) => factor.type).join('\u0000');

/**
 * Value identity for `replay` (H13). The policy is a union, so each arm gets
 * its own comparable signature:
 *
 * - a mode string compares as itself;
 * - a limits object compares by its two fields;
 * - a PREDICATE compares as the constant `fn`, because a function's identity is
 *   never stable across renders. The current closure is reached through a ref
 *   and called by a stable proxy, which is the same pattern `shouldIntercept`
 *   and `onUpgradeDiagnostic` already use here.
 */
const replaySignature = (replay?: ReplayPolicy): string => {
  if (replay === undefined) return 'none';
  if (typeof replay === 'string') return `mode:${replay}`;
  if (typeof replay === 'function') return 'fn';
  return `limits:${replay.maxBodyBytes ?? ''}:${replay.allowStreamingBody ?? ''}`;
};

const RECENT_LOGIN_SECONDS = 600;

/**
 * The person has just logged in and the server still asks: what that login did not meet, else undefined. `iat` is the time
 * of the login, because a page with no refresh token gets a new access token only from one.
 */
const loginShortfall = (token: Token | undefined, { acrValues, maxAge }: UpgradeChallenge) => {
  if (!token?.iat || Date.now() / 1000 - token.iat > (maxAge ?? RECENT_LOGIN_SECONDS)) return undefined;
  const required = requiredAcrLevel(acrValues);
  if (required !== undefined && Number(token.acr ?? 0) >= required) return undefined;
  return {
    obtained: token.acr ? { acrValues: token.acr, level: Number(token.acr) } : {},
    required: required === undefined ? {} : { acrValues, level: required },
  };
};

export const UpgradeProvider: FC<UpgradeProviderProps> = ({
  children,
  enabled = true,
  facade,
  backend,
  interceptFetch = false,
  requireChallengeChannel,
  shouldIntercept,
  replay,
  onCancel,
  onUpgradeDiagnostic,
  factors,
  maxAttempts,
  relyingPartyId,
  labels,
  title,
  onSignInRequired,
  signIn,
  stepUpRedirectUrl,
  failures = 'dialog',
  renderDialog,
}) => {
  const passflow = usePassflow();
  const upgradeFacade = facade ?? passflow.upgrade;

  const [prompt, setPrompt] = useState<UpgradePromptView | null>(null);
  const [state, setState] = useState<UpgradeHookState>({ status: 'idle' });
  const [selectedFactor, setSelectedFactor] = useState<UpgradeFactorType | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAlternatives, setShowAlternatives] = useState(false);
  const [outcome, setOutcome] = useState<UpgradeDialogOutcome | undefined>(undefined);
  const [codeState, setCodeState] = useState<UpgradeDialogCodeSent | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [installed, setInstalled] = useState(false);
  /** The open prompt continues on the hosted sign-in page (token-exchange mode). */
  const [redirectMode, setRedirectMode] = useState(false);
  /** Continue was pressed and the redirect has not answered yet. */
  const [redirectBusy, setRedirectBusy] = useState(false);

  /** The open prompt's resolver and rejecter. Cleared the instant either is used — H3's "once". */
  const pendingRef = useRef<PendingPrompt>(undefined);
  /** The open request, so the selection signal reaches the controller. */
  const requestRef = useRef<PromptRequest | null>(null);
  /** The factors the open prompt offers: the request's own, or those of them the user holds. */
  const offeredRef = useRef<readonly UpgradeFactor[]>([]);
  /** The Passflow server's list of the user's methods, read once per flight. */
  const heldRef = useRef<Promise<RegisteredTwoFactorMethod[]> | null>(null);
  /**
   * The factor last reported to the controller in this flight, so one selection
   * is one report (§13.2 T3). It outlives a prompt: when the controller asks
   * again after a failed answer, it names the factor the user was on.
   */
  const reportedFactorRef = useRef<UpgradeFactorType | null>(null);
  /** Set by `cancel()`: the user closed the dialog, so no terminal panel is shown. */
  const userCancelledRef = useRef(false);
  /**
   * H11 — cancellation is STICKY for the rest of the flight.
   *
   * After a submit the prompt's resolver is already spent, so `cancel()` has
   * nothing to answer and the cancellation was simply lost: the flight ran on,
   * and the controller re-prompted the user it had just been told to stop
   * asking. The intent is recorded here and answered at the first boundary the
   * controller offers — its next `prompt()` call — which settles the flight as
   * `UpgradeCancelledError` and so puts every surface on §13.3's asymmetric
   * contract (fetch resolves the untouched 401/403, axios and the imperative
   * seam reject, `useUpgrade().elevate` resolves `null`). Cleared when the
   * flight settles, so it can never leak into the next one.
   *
   * It cannot abort a request already on the wire: the core exposes no abort
   * channel for a round in progress, and inventing one here would be a second
   * lifecycle authority beside the controller (§13.2).
   */
  const cancelRequestedRef = useRef(false);

  // Callback props are read through refs so that re-rendering with a new inline
  // closure never tears down and reinstalls the interceptors.
  const shouldInterceptRef = useRef(shouldIntercept);
  const diagnosticRef = useRef(onUpgradeDiagnostic);
  shouldInterceptRef.current = shouldIntercept;
  diagnosticRef.current = onUpgradeDiagnostic;

  const { gate } = useContext(NavigationContext);
  const signInRef = useRef<(acrValues?: string) => void>(() => undefined);
  /** The level the next sign-in must ask for: set when the step-up cannot run here because there is no refresh token. */
  const signInLevelRef = useRef<string | undefined>(undefined);
  const signInHosted = (acrValues?: string) => {
    const fresh = { maxAge: 0 as const, acrValues };
    (gate?.startHosted?.(fresh) ?? startHostedSignIn(passflow, fresh)).catch((error: unknown) => {
      const { message } = new UpgradeRedirectFailedError(error);
      setOutcome({ kind: 'failed', error: new UpgradeUnavailableError(message) });
    });
  };
  signInRef.current = (acrValues) => {
    if (onSignInRequired) onSignInRequired();
    else if (signIn && !acrValues) signIn();
    else signInHosted(acrValues);
  };
  const hasOwnHandlerRef = useRef(false);
  const hasOwnSignIn = onSignInRequired !== undefined;
  hasOwnHandlerRef.current = hasOwnSignIn;
  const failuresRef = useRef(failures);
  failuresRef.current = failures;
  const stepUpRedirectRef = useRef(stepUpRedirectUrl);
  stepUpRedirectRef.current = stepUpRedirectUrl;
  // Narrowing and the redirect both act on the instance's own session, so neither applies to a facade passed in.
  const usesDefaultFacadeRef = useRef(facade === undefined);
  usesDefaultFacadeRef.current = facade === undefined;

  // H13: `factors` and `replay` are compared by VALUE in the install effect's
  // dependencies (see `factorsSignature` / `replaySignature`) and read through
  // these refs, so an inline array or an inline predicate no longer reinstalls
  // the interceptors on every render. `onCancel` needs neither: it is a string
  // union, so it already compares by value.
  const factorsRef = useRef(factors);
  const replayRef = useRef(replay);
  factorsRef.current = factors;
  replayRef.current = replay;

  /**
   * The stable stand-in for a caller-supplied replay PREDICATE. The non-function
   * arms are passed through untouched; this is only ever installed when the
   * policy is a function, and a change of arm changes the signature and
   * reinstalls, which is why the fallback is unreachable rather than a decision.
   */
  const replayPredicate = useCallback((info: UpgradeReplayInfo): boolean => {
    const policy = replayRef.current;
    return typeof policy === 'function' ? policy(info) : true;
  }, []);

  /** Resolves a pending prompt exactly once. The anti-leak primitive. */
  const settlePrompt = useCallback((result: UpgradePromptResult): boolean => {
    const pending = pendingRef.current;
    if (pending === undefined) return false;
    pendingRef.current = undefined;
    pending.resolve(result);
    return true;
  }, []);

  /**
   * Rejects a pending prompt exactly once. Core settles the flight as `UpgradeCancelledError` with `error` on `cause`,
   * and the dialog shows the panel that failure reads as.
   */
  const failPrompt = useCallback((error: unknown): void => {
    const pending = pendingRef.current;
    if (pending === undefined) return;
    pendingRef.current = undefined;
    pending.reject(error);
  }, []);

  /** The user's methods, read once per flight; a failed read is read again by the next flight. */
  const heldFactors = useCallback((): Promise<RegisteredTwoFactorMethod[]> => {
    if (heldRef.current === null) {
      const read = passflow.twoFactor.getRegisteredMethods({ purpose: 'upgrade' });
      heldRef.current = read;
      read.catch(() => {
        if (heldRef.current === read) heldRef.current = null;
      });
    }
    return heldRef.current;
  }, [passflow]);

  const clearPromptView = useCallback(() => {
    requestRef.current = null;
    offeredRef.current = [];
    reportedFactorRef.current = null;
    setRedirectMode(false);
    setRedirectBusy(false);
    setCodeState(null);
    setResendError(null);
    setPrompt(null);
    setSelectedFactor(null);
    setShowAlternatives(false);
    setBusy(false);
  }, []);

  /**
   * Shows `request` offering `offered`. Synchronous, so a prompt with nothing to wait for opens in the same call.
   * `redirect`: the step-up continues on the hosted sign-in page, so no factor is reported and no code is sent.
   */
  const openPrompt = useCallback((request: PromptRequest, offered: readonly UpgradeFactor[], redirect = false) => {
    // A prompt that re-opens after a failed answer stays on the factor the
    // user was on, when it is still offered; otherwise on the suggested one.
    const kept = offered.find((factor) => factor.type === reportedFactorRef.current);
    const active = kept ?? offered[0];

    offeredRef.current = offered;
    reportedFactorRef.current = null;
    setRedirectMode(redirect);
    setRedirectBusy(false);
    setSelectedFactor(kept?.type ?? null);
    // A prompt that re-opens holds a code the user already has, so it is no longer a new one.
    setCodeState(
      request.codeSent?.factor === active?.type && request.codeSent
        ? { ...codeStateOf(request.codeSent), phase: 'sent' }
        : null,
    );
    setResendError(null);
    setShowAlternatives(false);
    setBusy(false);
    setPrompt({ challenge: request.challenge, factors: offered, previousError: request.previousError });
    setState({ status: 'challenged', challenge: request.challenge, factors: offered.map((factor) => factor.type) });

    // A factor that sends a code is reported as the prompt opens, so the
    // code is on its way before the user does anything. The controller sends
    // nothing when it already holds a code for that factor. This runs once
    // per prompt, where an effect would run again on a remount.
    if (!redirect && active !== undefined && sendsCode(active)) {
      reportedFactorRef.current = active.type;
      request.onFactorSelected(active.type);
    }
  }, []);

  const promptHandler = useCallback<UpgradePromptHandler>(
    (request) =>
      new Promise<UpgradePromptResult>((resolve, reject) => {
        // H11: the user cancelled after submitting and the controller came back
        // for another answer. Answer the cancellation instead of re-opening a
        // dialog they already closed. A cookie tab whose session has ended has nobody to verify.
        if (cancelRequestedRef.current || hasCookieSessionEnded(passflow)) {
          userCancelledRef.current = true;
          resolve({ type: 'cancel' });
          return;
        }

        // Set synchronously, so a cancel, an unmount or a session change answers this prompt even while the user's
        // methods are still being read.
        pendingRef.current = { resolve, reject };
        requestRef.current = request;
        userCancelledRef.current = false;
        setOutcome(undefined);

        // Every answer about a code lands here. While a new code is being asked
        // for, that request's own answer decides the line.
        request.onCodeSent = (sent) => {
          if (requestRef.current !== request) return;
          setCodeState((current) =>
            current?.phase === 'sending' || current?.phase === 'requesting' ? current : codeStateOf(sent),
          );
        };

        const ownSession = usesDefaultFacadeRef.current;
        const isHosted = passflow.hostedSession !== undefined;
        if (ownSession && !isHosted && stepsUpByRedirect(passflow)) {
          openPrompt(request, request.factors, true);
          return;
        }

        // A challenge with no factor list of its own: offer only what the user holds. The hosted login page also narrows
        // the server's list for its own session.
        const narrow = ownSession && (isHosted || request.challenge.availableFactors === undefined);
        const current = () => requestRef.current === request && pendingRef.current !== undefined;
        const showHeld = (
          factors: readonly UpgradeFactor[],
          challenge: UpgradeChallenge,
          show: (held: readonly UpgradeFactor[]) => void,
        ) => {
          heldFactors().then(
            (methods) => {
              if (current()) show(heldUpgradeFactors(factors, methods, challenge));
            },
            (error: unknown) => {
              if (!current()) return;
              if (isMethodsReadUnsupported(error)) show(factors);
              else failPrompt(new UpgradeFactorsUnavailableError(error));
            },
          );
        };

        // Branch 2's channel (§13.2 T2): the controller pushes a raised bar and
        // a re-ranked list into the OPEN prompt, which updates without
        // resolving. Subscribed synchronously, before anything is awaited.
        request.onRequirementRaised = (next) => {
          const update = (offered: readonly UpgradeFactor[]) => {
            offeredRef.current = offered;
            setPrompt({ challenge: next.challenge, factors: offered, previousError: request.previousError });
            setState({ status: 'challenged', challenge: next.challenge, factors: offered.map((f) => f.type) });
          };
          if (narrow) showHeld(next.factors, next.challenge, update);
          else update(next.factors);
        };

        const open = (canRefresh = true) => {
          const show = (offered: readonly UpgradeFactor[]) => {
            if (canRefresh || offered.length === 0) return openPrompt(request, offered);
            const { acrValues } = request.challenge;
            // Only the hosted sign-in can be told a level. Any other login could end the same way again, so the person
            // is told first what helps.
            const shortfall =
              (hasOwnHandlerRef.current || !acrValues) &&
              loginShortfall(passflow.getParsedTokens()?.access_token, request.challenge);
            if (shortfall) {
              const message = loginNotEnoughMessage(offered.map((factor) => factor.type));
              return failPrompt(new UpgradeInsufficientError(shortfall.obtained, shortfall.required, message));
            }
            signInLevelRef.current = acrValues;
            failPrompt(new UpgradeSignInRequiredError());
          };
          if (narrow) showHeld(request.factors, request.challenge, show);
          else show(request.factors);
        };
        // The new level comes with a token refresh. Without a refresh token the person logs in again, with that level.
        const readsTokens = ownSession && !isHosted && passflow.getDeliveryMode() === TokenDeliveryMode.JsonBody;
        if (!readsTokens || passflow.getCachedTokens()?.refresh_token) return open();
        passflow.getTokens(false).then(
          (tokens) => {
            if (current()) open(!tokens || Boolean(tokens.refresh_token));
          },
          () => open(),
        );
      }),
    [passflow, openPrompt, heldFactors, failPrompt],
  );

  const handleFlightSettled = useCallback(
    (summary: UpgradeFlightSummary) => {
      cancelRequestedRef.current = false;
      heldRef.current = null;
      const signInLevel = signInLevelRef.current;
      signInLevelRef.current = undefined;
      setState(summaryToState(summary));
      clearPromptView();
      const signInRequired =
        summary.terminal === 'failed' && dialogOutcomeFromError(summaryError(summary)) === 'sign-in-required';
      // Cleared here as well as when a prompt opens: a flight can settle without ever prompting, and a cancel from an
      // earlier flight must not hide its outcome.
      const userCancelled = userCancelledRef.current;
      userCancelledRef.current = false;
      const session = passflow.hostedSession;
      const sessionChanged = session !== undefined && sessionChangeOf(summary.error) !== undefined;
      if (
        userCancelled ||
        sessionChanged ||
        onlyRepeatFailed(summary) ||
        (failuresRef.current === 'caller' && summary.terminal !== 'success')
      ) {
        setOutcome(undefined);
      } else if (signInRequired) {
        setOutcome(undefined);
        // The end of the hosted session has asked for the sign-in already.
        if (session?.state.status !== 'signed-out') signInRef.current(signInLevel);
      } else {
        setOutcome(summaryToOutcome(summary));
      }
    },
    [passflow, clearPromptView],
  );

  // A layout effect, so the facade is enabled in the commit that brings it. The hosted login elevates through the
  // facade from an awaited network answer, which can run between a commit and its passive effects; a facade that is
  // not enabled yet rejects that elevation as unavailable.
  useIsomorphicLayoutEffect(() => {
    if (!enabled) {
      setInstalled(false);
      return;
    }

    const teardown = upgradeFacade.enable({
      prompt: promptHandler,
      backend,
      interceptFetch,
      requireChallengeChannel,
      // usePushEnrolment does its own step-up: a replay would send the old device proof, and the server ends the session.
      shouldIntercept: (url) => !isPushEnrolmentUrl(url) && shouldInterceptRef.current?.(url) !== false,
      replay: typeof replayRef.current === 'function' ? replayPredicate : replayRef.current,
      onCancel,
      onUpgradeDiagnostic: onUpgradeDiagnostic === undefined ? undefined : (d) => diagnosticRef.current?.(d),
      factors: factorsRef.current,
      maxAttempts,
      relyingPartyId,
      onFlightSettled: handleFlightSettled,
    });
    setInstalled(true);

    return () => {
      // The anti-leak rule: never leave the controller awaiting an answer.
      settlePrompt({ type: 'cancel' });
      teardown();
      setInstalled(false);
    };
    // `backend` is compared by value so a fresh array literal does not reinstall.
  }, [
    passflow,
    upgradeFacade,
    enabled,
    Array.isArray(backend) ? backend.join('\u0000') : backend,
    interceptFetch,
    requireChallengeChannel,
    onUpgradeDiagnostic === undefined,
    // H13: compared by value, never by identity — an inline policy object, an
    // inline predicate or a fresh factor array must not reinstall.
    replaySignature(replay),
    replayPredicate,
    onCancel,
    factorsSignature(factors),
    maxAttempts,
    relyingPartyId,
    promptHandler,
    handleFlightSettled,
    settlePrompt,
  ]);

  /**
   * Publishes this provider's instance to the free-function adapters, twice,
   * for two different reasons — and both are load-bearing.
   *
   * **The render-phase write** exists because React runs a child's effects
   * before the parent's in the same commit, so the documented
   * `useEffect(() => attachAuth(api), [])` in a child would otherwise reach
   * `requireInstance` with nothing registered and throw — and a throw inside an
   * effect unmounts the tree. Publishing in render makes attach order
   * irrelevant. It is guarded and idempotent, so a re-render or a discarded
   * Strict-Mode render changes nothing.
   *
   * **The effect re-registers and releases through the same call**, so the pair
   * is symmetric: `registerUpgradeAuthInstance` returns the release for its own
   * registration, and that release is deferred by a microtask and cancelled by
   * any registration in the meantime (see `utils/upgrade-auth`). React Strict
   * Mode mounts, unmounts and remounts effects in development, and a cleanup
   * that released immediately would leave the registry empty for the remount —
   * render does not run again, and the child-before-parent effect order holds
   * on the remount pass as well, so the re-registration here cannot be early
   * enough on its own. Measured, not assumed: with an immediate release the
   * remounting child's `attachAuth` throws.
   *
   * A ref cannot be the publication channel, which is why this is not the ref
   * shape: the free functions are bare module imports called by code that never
   * sees this component's context or refs, so the module-level registry is the
   * only channel children can read.
   */
  if (upgradeAuthInstance() !== passflow) registerUpgradeAuthInstance(passflow);
  useEffect(() => registerUpgradeAuthInstance(passflow), [passflow]);

  /**
   * The session-change reset. The core discards its controller here; the view
   * of it must go with it, or a dialog from the old session would collect an
   * answer that can only elevate the new one.
   *
   * Not for the hosted step-up: it elevates the hosted session cookie, which a
   * sign-in or sign-out of the instance's stored tokens leaves as it was.
   */
  const elevatesHostedSession = upgradeFacade === passflow.hostedUpgrade;
  const resetView = useCallback(() => {
    cancelRequestedRef.current = false;
    heldRef.current = null;
    settlePrompt({ type: 'cancel' });
    clearPromptView();
    setOutcome(undefined);
    setState({ status: 'idle' });
  }, [settlePrompt, clearPromptView]);
  useEffect(() => {
    if (elevatesHostedSession) return;
    const subscriber: PassflowSubscriber = {
      onAuthChange: (event) => {
        resetView();
        // Core keeps this flight, unlike on SignIn and SignOut: when it settles, the dialog stays closed.
        userCancelledRef.current = event === PassflowEvent.SessionExpired;
      },
    };
    const events = [PassflowEvent.SignIn, PassflowEvent.SignOut, PassflowEvent.SessionExpired];
    passflow.subscribe(subscriber, events);
    return () => passflow.unsubscribe(subscriber, events);
  }, [passflow, elevatesHostedSession, resetView]);

  /**
   * The same reset for the hosted login page's own session: only when it ends or names another person, because the
   * read after a step-up also reports a change. A known session that ended asks for a new sign-in.
   */
  const knownSubRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const session = passflow.hostedSession;
    if (!session) return;
    const follow = () => {
      const { state } = session;
      if (state.status !== 'signed-in' && state.status !== 'signed-out') return;
      const known = knownSubRef.current;
      const sub = state.status === 'signed-in' ? state.session.sub : undefined;
      knownSubRef.current = sub;
      if (sub !== undefined && (known === undefined || known === sub)) return;
      failPrompt(new UpgradeSessionChangedError());
      resetView();
      if (sub === undefined && known !== undefined) signInRef.current();
    };
    follow();
    const subscriber: PassflowSubscriber = { onAuthChange: follow };
    const events = [PassflowEvent.HostedSessionChanged];
    passflow.subscribe(subscriber, events);
    return () => passflow.unsubscribe(subscriber, events);
  }, [passflow, failPrompt, resetView]);

  const selectFactor = useCallback((factor: UpgradeFactorType) => {
    setSelectedFactor(factor);
    if (reportedFactorRef.current === factor) return;
    reportedFactorRef.current = factor;
    const request = requestRef.current;
    setResendError(null);
    // The line about another factor's code would be stale once this one asks for its own.
    if (offeredRef.current.some((offered) => offered.type === factor && sendsCode(offered))) {
      setCodeState((current) => (current?.factor === factor ? current : null));
    }
    // §13.2 T3: the selection boundary, reported before any answer is
    // submitted. `selected` is defined off this call and off nothing else.
    request?.onFactorSelected(factor);
  }, []);

  /**
   * Asks for a new code. A refusal leaves the code sent before in force, so it
   * only shows a message; an answer for a prompt that has since been replaced
   * is dropped.
   */
  const resend = useCallback((factor: UpgradeFactorType) => {
    const request = requestRef.current;
    if (request === null) return;
    setResendError(null);
    // With a code already known the line keeps naming it; with none there is nothing to name yet.
    setCodeState((current) =>
      current?.factor === factor && current.phase !== 'requesting'
        ? { ...current, phase: 'sending' }
        : { factor, phase: 'requesting' },
    );
    request.resend(factor).then(
      (sent) => {
        if (requestRef.current !== request) return;
        setCodeState((current) =>
          current?.factor === factor ? { ...codeStateOf(sent), phase: sent.resent ? 'resent' : 'unchanged' } : current,
        );
      },
      (error: unknown) => {
        if (requestRef.current !== request) return;
        setCodeState((current) => {
          if (current?.factor !== factor) return current;
          if (current.phase === 'requesting') return null;
          return current.phase === 'sending' ? { ...current, phase: 'sent' } : current;
        });
        setResendError(upgradeResendErrorMessage(error));
      },
    );
  }, []);

  const submit = useCallback(
    (code?: string) => {
      const request = requestRef.current;
      if (request === null || pendingRef.current === undefined) return;
      const factor = selectedFactor ?? offeredRef.current[0]?.type;
      if (factor === undefined) return;
      if (reportedFactorRef.current !== factor) {
        // A submit that skipped the picker still selected a factor — the
        // suggested one — and the controller must hear it before the ceremony.
        reportedFactorRef.current = factor;
        request.onFactorSelected(factor);
      }
      setResendError(null);
      setBusy(true);
      setState({ status: 'submitting' });
      settlePrompt({ type: 'submit', factor, code });
    },
    [selectedFactor, settlePrompt],
  );

  const cancel = useCallback(() => {
    userCancelledRef.current = true;
    cancelRequestedRef.current = true;
    if (!settlePrompt({ type: 'cancel' })) {
      // Nothing was pending: either a terminal panel is on screen, or an answer
      // is in flight. Close it either way — the sticky flag answers the
      // controller's next prompt, and leaving a busy dialog open would ask the
      // user to wait for a flight they have abandoned.
      setOutcome(undefined);
    }
    clearPromptView();
    setState({ status: 'idle' });
  }, [settlePrompt, clearPromptView]);

  const dismiss = useCallback(() => {
    setOutcome(undefined);
  }, []);

  /**
   * Token-exchange mode: sends the browser to the hosted sign-in for the step-up. Once it navigates, the page unloads
   * and nothing is replayed. A redirect that does not start fails the prompt, which shows `unavailable`.
   */
  const redirectStepUp = useCallback(() => {
    const request = requestRef.current;
    if (request === null || pendingRef.current === undefined) return;
    setRedirectBusy(true);
    startStepUpRedirect(passflow, request.challenge, stepUpRedirectRef.current).catch((error: unknown) => {
      if (requestRef.current !== request) return;
      setRedirectBusy(false);
      failPrompt(new UpgradeRedirectFailedError(error));
    });
  }, [passflow, failPrompt]);

  const signInAgain = useCallback(() => {
    setOutcome(undefined);
    signInRef.current();
  }, []);

  const toggleAlternatives = useCallback(() => {
    setShowAlternatives((shown) => !shown);
  }, []);

  const elevate = useCallback(
    async (options?: UpgradeElevateOptions): Promise<UpgradeSettledState | null> => {
      const requested = statedBar(options?.challenge ?? options);
      const waiter: Waiter = requested === undefined ? { kind: 'imperative' } : { kind: 'imperative', requested };
      try {
        await upgradeFacade.elevate(options?.challenge ?? imperativeChallenge(options), waiter);
        return { status: 'success' };
      } catch (error) {
        const sessionChange = passflow.hostedSession && sessionChangeOf(error);
        if (sessionChange) throw sessionChange;
        // The one surface where cancellation resolves `null`: there the
        // cancellation IS the whole value (§13.3).
        if (dialogOutcomeFromError(error) === 'cancelled') return null;
        return errorStateOf(asError(error));
      }
    },
    [passflow, upgradeFacade],
  );

  const value = useMemo<UpgradeContextValue>(
    () => ({
      enabled: enabled && installed,
      hasOwnSignIn,
      state,
      prompt,
      selectedFactor,
      selectFactor,
      submit,
      cancel,
      dismiss,
      elevate,
    }),
    [enabled, installed, hasOwnSignIn, state, prompt, selectedFactor, selectFactor, submit, cancel, dismiss, elevate],
  );

  const dialogState = toDialogState({
    prompt:
      prompt === null ? null : { challenge: prompt.challenge, factors: prompt.factors, previousError: prompt.previousError },
    outcome,
    ui: {
      selected: selectedFactor,
      busy,
      showAlternatives,
      codeSent: codeState,
      resendError,
      redirect: redirectMode ? { busy: redirectBusy } : undefined,
    },
    labels,
    handlers: {
      onSelectFactor: selectFactor,
      onToggleAlternatives: toggleAlternatives,
      onSubmit: submit,
      onCancel: cancel,
      onDismiss: dismiss,
      onResend: resend,
      onSignIn: signInAgain,
      onRedirect: redirectStepUp,
    },
  });

  const dialogProps: UpgradeDialogProps = {
    open: prompt !== null || outcome !== undefined,
    title,
    state: dialogState,
  };

  return (
    <UpgradeContext.Provider value={value}>
      {children}
      {/* Mounted after `children` so it overlays them. */}
      {renderDialog === undefined ? <UpgradeDialog {...dialogProps} /> : renderDialog(dialogProps)}
    </UpgradeContext.Provider>
  );
};
