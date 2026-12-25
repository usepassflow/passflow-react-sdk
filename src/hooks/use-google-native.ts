import {
  NativeSignInError,
  type Passflow,
  type PassflowAuthOptions,
  type PassflowAuthorizationResponse,
  Providers,
} from '@passflow/core';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { PassflowContext } from '@/context';
import type { AuthUiError, FederatedLanding } from '@/types';
import {
  authErrorFrom,
  invitationEnd,
  readEmailVerificationStep,
  readLastSignInMethod,
  serverErrorIdFrom,
  useUrlParams,
  withoutOwnRedirect,
} from '@/utils';
import { clearInvitationReturn } from '@/utils/invitation-return';
import { lacksSession } from '@/utils/lacks-session';
import { useLoadAppSettings } from './use-app-settings';
import { usePassflow } from './use-passflow';
import { useFederatedStartPayload, useProvider } from './use-provider';

/**
 * How a Google sign-in through the browser's picker ended. A click (`signIn`) and a page-open attempt (`autoSignIn`)
 * return the same type, so the form handles both with one function.
 */
export type GoogleNativeResult =
  /** Tokens, an exchanged code, or an OIDC answer the provider's interceptor has already followed. */
  | { status: 'signed-in'; answer: PassflowAuthorizationResponse }
  /** Core holds a pending sign-in that still owes a second factor. */
  | { status: 'two-factor-required'; answer: PassflowAuthorizationResponse }
  /** The account must prove its email address with a code first. */
  | { status: 'email-code-required'; answer: PassflowAuthorizationResponse }
  /** The server refused or could not be reached. Show `error`; nothing navigated. */
  | { status: 'failed'; error: AuthUiError }
  /** The hook has already started the redirect sign-in. */
  | { status: 'fallback' }
  /** The picker closed without a token. Stay on the page; the next click redirects. */
  | { status: 'dismissed' }
  /** Nothing happened: a page-open attempt that did not run or ended before a token, or a sign-in already running. */
  | { status: 'none' };

/** What `useGoogleNative` returns. Its functions keep their identity across renders. */
export type UseGoogleNative = {
  /** The browser's Google picker can be used here, for a click. While it is `false`, a click redirects. */
  available: boolean;
  /**
   * The signal for page-open effects: `available`, on a page that did not load as a sign-in landing and with no second
   * factor pending, and under an OIDC parent only once its silent session exchange has fallen back to the sign-in form
   * and the parent's metadata allows prompting the user.
   */
  autoAvailable: boolean;
  /** A click is running, or a page-open attempt holds a token. Every other sign-in control should be disabled. */
  pending: boolean;
  /** `pending`, read synchronously: for a check at the moment an action starts. */
  isPending: () => boolean;
  /** A click on the Google button. Never redirects on a server refusal: that comes back as `'failed'`. */
  signIn: (inviteToken?: string, options?: PassflowAuthOptions) => Promise<GoogleNativeResult>;
  /** The picker offered when the page opens, to a returning Google user. Never redirects. */
  autoSignIn: (signal: AbortSignal) => Promise<GoogleNativeResult>;
  /** Aborts a page-open attempt that holds no token yet, and ends page open for this mount. */
  cancelAuto: () => void;
};

/**
 * A click that found the picker unusable. Later clicks on this page redirect at once. Only a click sets it; a page
 * load resets it.
 */
let nativeRefused = false;

const NONE: GoogleNativeResult = { status: 'none' };
const ID_TOKEN_INVALID = 'error.federated.idtoken.invalid';

type Probe = { instance: Passflow; key: string; result: boolean };

/**
 * Google sign-in through the browser's own account picker (FedCM), with the redirect as the fallback. On a page where
 * it is `available`, this hook is the only code that starts the Google redirect.
 */
export const useGoogleNative = (
  redirectUrl?: string,
  createTenant?: boolean,
  federatedLanding?: FederatedLanding,
): UseGoogleNative => {
  const passflow = usePassflow();
  const context = useContext(PassflowContext);
  const googleNative = context?.googleNative;
  const appId = context?.state.appId;
  // Loads the settings when no form on the page has, so the hook works on its own under `PassflowProvider`.
  useLoadAppSettings();
  const appSettings = context?.state.appSettings;
  const google = appSettings?.google;
  const { federatedWithRedirect } = useProvider(redirectUrl, createTenant, federatedLanding);
  const startPayload = useFederatedStartPayload(redirectUrl, createTenant, federatedLanding);
  const { get } = useUrlParams({ invite_token: '' });
  const inviteTokenFromUrl = get('invite_token') ?? undefined;

  const [pending, setPending] = useState(false);
  const [probe, setProbe] = useState<Probe | null>(null);
  const autoRef = useRef<AbortController | null>(null);
  const autoHoldsTokenRef = useRef(false);
  const inFlightRef = useRef(false);
  const autoEndedRef = useRef(false);

  // The native start carries no `state`, so an app that needs it echoed keeps the redirect. Only `state` and
  // `parent_challenge_id` are used at render; a sign-in takes the payload's URLs from the latest render, and they are
  // empty on the server.
  const { state: handOffState, parent_challenge_id } = startPayload(Providers.google);
  const oidcParent = context?.oidcParent;
  const underParent = (oidcParent !== undefined && oidcParent !== 'none') || parent_challenge_id !== undefined;
  // The native answer cannot carry an invitation's destination: a standalone invitation keeps the redirect. Under a
  // parent, the parent decides where the user goes. With a hosted session the page itself keeps the destination.
  const keepsRedirect = (inviteToken?: string): boolean => !passflow.hostedSession && !underParent && Boolean(inviteToken);
  const gatesOpen =
    googleNative !== false && Boolean(google?.client_id) && handOffState === undefined && !keepsRedirect(inviteTokenFromUrl);
  const gateKey = `${google?.client_id}|${google?.token_delivery}`;
  const available = gatesOpen && probe?.instance === passflow && probe.key === gateKey && probe.result;
  // A sign-in landing or a pending second factor is still finishing a sign-in: nothing opens by itself. Under a parent,
  // a page open waits for the silent session exchange to fall back to a form that may prompt.
  const autoAvailable =
    available &&
    context?.landed !== true &&
    !passflow.isTwoFactorVerificationRequired() &&
    (!underParent || oidcParent === 'sign-in-form');

  useEffect(() => {
    if (!gatesOpen) return;
    let cancelled = false;
    const instance = passflow;
    const key = gateKey;
    void passflow.googleNativeAvailable().then((result) => {
      if (!cancelled) setProbe({ instance, key, result });
    });
    return () => {
      cancelled = true;
    };
  }, [passflow, gatesOpen, gateKey]);

  const nativePayload = (inviteToken?: string) => {
    const { redirect_url, scopes, create_tenant } = startPayload(Providers.google);
    const payload = { redirect_url, scopes, create_tenant, invite_token: inviteToken || undefined, parent_challenge_id };
    return passflow.hostedSession ? withoutOwnRedirect(payload, window.location.origin) : payload;
  };

  // Called only for a sign-in the server accepted: its invitation may say where the sign-in ends.
  const keepIssuedAddress = (inviteToken: string | undefined, answer: PassflowAuthorizationResponse) => {
    if (context?.hosted) context.hosted.issuedAddress.current = invitationEnd(inviteToken, answer);
  };

  const resultOf = (answer: PassflowAuthorizationResponse): GoogleNativeResult => {
    if (lacksSession(passflow, answer)) throw new Error('The answer carries no session');
    if (readEmailVerificationStep(answer) !== null) return { status: 'email-code-required', answer };
    if (passflow.isTwoFactorVerificationRequired()) return { status: 'two-factor-required', answer };
    return { status: 'signed-in', answer };
  };

  const failed = (error: unknown, inviteToken?: string): GoogleNativeResult => {
    console.error('[passflow] google-native sign-in failed', error);
    return { status: 'failed', error: authErrorFrom(error, 'sign-in', 'google-native', Boolean(inviteToken)) };
  };

  // `'fallback'` only once the redirect has started: core throws at once when it cannot start it (no app id yet).
  const redirect = (inviteToken?: string, options?: PassflowAuthOptions): GoogleNativeResult => {
    try {
      federatedWithRedirect(Providers.google, inviteToken, options);
    } catch (error) {
      return failed(error);
    }
    return { status: 'fallback' };
  };

  const isPending = useCallback(() => inFlightRef.current || autoHoldsTokenRef.current, []);

  const cancelAuto = useCallback(() => {
    autoEndedRef.current = true;
    // Core ignores the abort once it holds the token.
    autoRef.current?.abort();
  }, []);

  const signInNow = async (inviteToken?: string, options?: PassflowAuthOptions): Promise<GoogleNativeResult> => {
    if (isPending()) return NONE;
    cancelAuto();
    if (!available || options?.agentTool || nativeRefused || keepsRedirect(inviteToken)) {
      return redirect(inviteToken, options);
    }
    if (context?.hosted) clearInvitationReturn();
    inFlightRef.current = true;
    setPending(true);
    try {
      const answer = await passflow.googleNativeSignIn({ mode: 'active', ...nativePayload(inviteToken) }, options);
      keepIssuedAddress(inviteToken, answer);
      return resultOf(answer);
    } catch (error) {
      if (error instanceof NativeSignInError) {
        nativeRefused = true;
        switch (error.reason) {
          case 'unsupported':
          case 'provider':
            return redirect(inviteToken, options);
          case 'dismissed':
            // Chrome reports a real dismissal with the same error as other failures: stay, the next click redirects.
            return { status: 'dismissed' };
        }
      }
      // An unusable ID token would be refused again; any other refusal is worth a new sign-in.
      if (serverErrorIdFrom(error) === ID_TOKEN_INVALID) nativeRefused = true;
      // A refusal by the server says nothing about the picker, and the redirect would get the same answer.
      return failed(error, inviteToken);
    } finally {
      inFlightRef.current = false;
      setPending(false);
    }
  };

  const autoSignInNow = async (signal: AbortSignal): Promise<GoogleNativeResult> => {
    if (!autoAvailable || signal.aborted || autoEndedRef.current) return NONE;
    // One page-open attempt at a time: an earlier one still running keeps its place.
    if (isPending() || (autoRef.current && !autoRef.current.signal.aborted)) return NONE;
    // A page open must not spend an anti-bot solution or show a captcha.
    if (appSettings?.bot_mode === 'human_only') return NONE;
    if (readLastSignInMethod(appId) !== 'google') return NONE;
    if (context?.hosted) clearInvitationReturn();
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort, { once: true });
    autoRef.current = controller;
    let holdsToken = false;
    try {
      const answer = await passflow.googleNativeSignIn({
        mode: 'passive',
        ...nativePayload(inviteTokenFromUrl),
        signal: controller.signal,
        onToken: () => {
          holdsToken = true;
          autoHoldsTokenRef.current = true;
          setPending(true);
        },
      });
      keepIssuedAddress(inviteTokenFromUrl, answer);
      return resultOf(answer);
    } catch (error) {
      // Before a token, a refusal, a closed prompt or an abort says nothing about a click's picker: stay silent.
      if (!holdsToken) return NONE;
      return failed(error, inviteTokenFromUrl);
    } finally {
      signal.removeEventListener('abort', abort);
      if (autoRef.current === controller) autoRef.current = null;
      if (holdsToken) {
        autoHoldsTokenRef.current = false;
        setPending(false);
      }
    }
  };

  // Stable functions that run the latest render's attempt.
  const latestRef = useRef({ signIn: signInNow, autoSignIn: autoSignInNow });
  latestRef.current = { signIn: signInNow, autoSignIn: autoSignInNow };
  const signIn = useCallback(
    (inviteToken?: string, options?: PassflowAuthOptions) => latestRef.current.signIn(inviteToken, options),
    [],
  );
  const autoSignIn = useCallback((signal: AbortSignal) => latestRef.current.autoSignIn(signal), []);

  return { available, autoAvailable, pending, isPending, signIn, autoSignIn, cancelAuto };
};

/**
 * Offers the picker once per mount when the sign-in form opens. `shown` is read when the attempt would start; a later
 * change of it starts nothing, so leaving the form and coming back does not open the picker again.
 */
export const useGooglePageOpen = (
  google: Pick<UseGoogleNative, 'autoAvailable' | 'autoSignIn'>,
  shown: boolean,
  onResult: (result: GoogleNativeResult) => void,
): void => {
  const settled = useRef(false);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const autoSignInRef = useRef(google.autoSignIn);
  autoSignInRef.current = google.autoSignIn;
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  // One attempt per mount, started when `autoAvailable` turns true; the rest is read from refs.
  useEffect(() => {
    if (!google.autoAvailable || !shownRef.current || settled.current) return;
    const controller = new AbortController();
    void autoSignInRef.current(controller.signal).then((result) => {
      // The cleanup aborted it before a token: leave `settled` unset, so the next run (StrictMode) tries again.
      if (controller.signal.aborted && result.status === 'none') return;
      settled.current = true;
      onResultRef.current(result);
    });
    return () => controller.abort();
  }, [google.autoAvailable]);
};
