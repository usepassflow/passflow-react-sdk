import { type Passflow, PassflowEvent, type PassflowEventPayload, type PassflowSubscriber } from '@passflow/core';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  createBrowserHistory,
  type FlowHistory,
  type FlowLocation,
  navigateThrough,
} from '@/components/flow/passflow/flow-router';
import type { NavigateFunction, NavigationContextType } from '@/context';
import {
  forgetReturnPath,
  goToHostedSignIn,
  hasSignedOutHere,
  openHostedPage,
  readIssuer,
  rememberReturnPath,
  serverConnection,
  takeReturnPath,
  withoutConnection,
} from '@/utils/hosted-sign-in';
import { hasStoredHostedStart } from '@/utils/second-factor';
import { readParentChallengeIdFromURL } from '@/utils/url-params';
import { hasConnectionAndIss, isStep, promptsLogin } from './gate-decision';
import { type HostedPageFlow, isAppPage, matchAddress, type ResolvedScreens } from './resolve-screens';

/** What happened to the session on this page load, as far as the address alone does not tell. */
type GateMemory = {
  /** Where this tab's own sign-in ended. It stops counting when the address moves. */
  signedInAt: FlowLocation | null;
  /** The signed-in user asked for the sign-in form. The next change of the session ends that. */
  asksAgain: boolean;
  /** The last session ended by a sign-out or for another user. */
  hasSignedOut: boolean;
  /** A session ended, for any reason, and nobody signed in since. */
  hasEnded: boolean;
  /** The user has clicked something since the page loaded or the session changed, so a move is theirs. */
  hasClicked: boolean;
};

export type SignInGateState = {
  history: FlowHistory;
  /** Moves the address in the app, with no page load, also while no flow is mounted. */
  navigate: NavigateFunction;
  firstAddress: FlowLocation | null;
  /** A signed-out user sees nothing of the app. */
  isRequired: boolean;
  /**
   * Goes to the hosted page of a flow. By itself, it takes the `connection` of this page's address along, but not one the
   * server opened the app with after a login there: the session of that login answers.
   */
  start: (flow: HostedPageFlow, isAutomatic?: boolean) => Promise<void>;
  /** Asks the server for its shared session before the app's own form. The form shows when that cannot start. */
  askServer: (flow: HostedPageFlow) => Promise<void>;
  /** That start is made, and the browser is on its way. */
  isAskingServer: { current: boolean };
  /** Goes to the sign-in, in the app or hosted, in place of this page. The remembered page stays. */
  signIn: () => Promise<void>;
  /** Remembers this page of the app, to open after the sign-in. */
  remember: () => void;
  /** Whether the server or the app itself put `connection` into this page's address is not known yet. */
  mustReadIssuer: () => boolean;
  /** Asks the server for its name, once. The gate is made anew with the answer. */
  readIssuer: () => void;
  /** The SSO connection this page loaded with, and the server's `iss`, as the query of the sign-in form. */
  connectionSearch: () => string;
  /** The start that needs no click has run on this page load. It is never cleared. */
  hasStarted: { current: boolean };
  /**
   * This page loaded while an earlier start had no answer: a server may drop it, and starting again would loop. Not when the
   * server opened the app after a login there: that login came after the start.
   */
  isUnanswered: boolean;
  /** This page loaded as the return of a sign-in. */
  cameBack: boolean;
  /** The path, query and fragment of `redirectUrl`. */
  home: string;
  relyingPartyId?: string;
  signInPath: string;
  /** Undefined when the app takes no invitations. */
  invitationPath?: string;
  /** Undefined when the app shows no step of a sign-in. */
  twoFactorVerifyPath?: string;
  /** A ref: a move of the address renders before a state set in the same call would. */
  memory: { current: GateMemory };
  /** The user must sign in again and then come back to this page. Not set for a hosted sign-in: a step-up starts that sign-in through `context`. */
  signInAndReturn?: () => void;
  /** For the screens. */
  context: NonNullable<NavigationContextType['gate']>;
};

type SignInGateOptions = {
  isOn: boolean;
  isRequired: boolean;
  screens: ResolvedScreens;
  passflow: Passflow;
  /** The address this page loaded with, read before core cleans it. */
  arrival: { history: FlowHistory; address: FlowLocation | null; href: string };
  /** This page loaded as the return of a sign-in this tab started, or with tokens. */
  landed: boolean;
  redirectUrl?: string;
  relyingPartyId?: string;
};

/** What a refused return says, for the sign-in form to show. */
export const errorsOf = (location: FlowLocation): string => {
  const from = new URLSearchParams(location.search);
  const to = new URLSearchParams();
  for (const name of ['error', 'message', 'connection_id']) {
    const value = from.get(name);
    if (value) to.set(name, value);
  }
  return to.toString();
};

/**
 * Hears also a link of the app's own router, which moves the address with no `popstate`, where the browser has the
 * Navigation API. One microtask later: a router may move inside a React effect that must not render.
 */
const createGateHistory = (): FlowHistory => {
  const history = createBrowserHistory();
  return {
    ...history,
    subscribe: (listener) => {
      const stop = history.subscribe(listener);
      const later = () => queueMicrotask(listener);
      window.navigation?.addEventListener('currententrychange', later);
      return () => {
        stop();
        window.navigation?.removeEventListener('currententrychange', later);
      };
    },
  };
};

export const readArrival = (): SignInGateOptions['arrival'] => {
  const history = createGateHistory();
  const isServer = typeof window === 'undefined';
  return { history, address: isServer ? null : history.read(), href: isServer ? '' : window.location.href };
};

/** What the provider needs to answer the screens' addresses. Undefined when it answers none. */
export const useSignInGate = ({
  isOn,
  isRequired,
  screens,
  passflow,
  arrival,
  landed,
  redirectUrl,
  relyingPartyId,
}: SignInGateOptions): SignInGateState | undefined => {
  const memory = useRef<GateMemory>({
    signedInAt: null,
    asksAgain: false,
    hasSignedOut: false,
    hasEnded: false,
    hasClicked: false,
  });
  const hasStarted = useRef(false);
  const isAskingServer = useRef(false);
  const [, render] = useReducer((count: number) => count + 1, 0);
  const { history, address, href } = arrival;

  useEffect(() => {
    if (!isOn) return;
    const subscriber: PassflowSubscriber = {
      onAuthChange: (eventType, payload) => {
        if (eventType === PassflowEvent.SignIn) {
          const isHere = (payload as PassflowEventPayload[PassflowEvent.SignIn] | undefined)?.origin !== 'other-tab';
          memory.current = {
            signedInAt: isHere ? history.read() : null,
            asksAgain: false,
            hasSignedOut: false,
            hasEnded: false,
            hasClicked: false,
          };
        } else if (eventType !== PassflowEvent.TokenCacheExpired || !passflow.isAuthenticated()) {
          // An access token that ran out ends only a session that cannot refresh.
          const isOver =
            eventType === PassflowEvent.SignOut ||
            (payload as PassflowEventPayload[PassflowEvent.SessionExpired] | undefined)?.reason === 'identity_changed';
          if (isOver) forgetReturnPath();
          memory.current = {
            signedInAt: null,
            asksAgain: false,
            hasSignedOut: isOver || memory.current.hasSignedOut,
            hasEnded: true,
            hasClicked: false,
          };
        }
        render();
      },
    };
    passflow.subscribe(subscriber, [
      PassflowEvent.SignIn,
      PassflowEvent.SignOut,
      PassflowEvent.SessionExpired,
      PassflowEvent.TokenCacheExpired,
    ]);
    const onClick = () => {
      memory.current.hasClicked = true;
    };
    window.addEventListener('click', onClick, true);
    return () => {
      passflow.unsubscribe(subscriber);
      window.removeEventListener('click', onClick, true);
    };
  }, [isOn, passflow, history]);

  /** Remembers the page the app left for the sign-in. Set below: it needs the current screens. */
  const rememberLeft = useRef<(from: string) => void>(() => undefined);
  /** The gate itself is moving the address. A ref: StrictMode makes the gate twice. */
  const isOwnMove = useRef(false);
  const { pathPrefix, home: defaultHome, flows } = screens;
  useEffect(() => {
    if (!isOn || isRequired) return;
    // A guard of the app may have moved the first page already: a child's effects run before these. It is asked again
    // when the server gives the sign-in another address.
    if (address && history.read() !== address) rememberLeft.current(href);
    const onMove = ({ navigationType, from }: NavigationCurrentEntryChangeEvent) => {
      if ((navigationType === 'push' || navigationType === 'replace') && from?.url) rememberLeft.current(from.url);
    };
    window.navigation?.addEventListener('currententrychange', onMove);
    return () => window.navigation?.removeEventListener('currententrychange', onMove);
  }, [isOn, isRequired, history, address, href, flows.signIn.path]);

  const [hadStart] = useState(hasStoredHostedStart);
  const [issuer, setIssuer] = useState<string | null>();
  const isReadingIssuer = useRef(false);
  const [searched] = useState(() => new URLSearchParams(address?.search));
  // An app may write its list inline: only a change of an address or of who answers it makes another gate.
  const screensKey = JSON.stringify([
    pathPrefix,
    defaultHome,
    screens.routes,
    Object.values(flows).map((flow) => ({ ...flow, component: undefined })),
  ]);
  return useMemo(() => {
    if (!isOn) return undefined;
    const isSignInHosted = flows.signIn.kind === 'redirect';
    const signInPath = flows.signIn.path;
    const navigate = navigateThrough(history);
    const signInAgain = () => {
      memory.current = { ...memory.current, asksAgain: true };
    };
    // A server render shows nothing that depends on them.
    const isServer = typeof window === 'undefined';
    const origin = isServer ? 'http://localhost' : window.location.origin;
    const target = new URL(redirectUrl ?? defaultHome, origin);
    const screen = matchAddress(target.pathname, screens);
    // A signed-in user cannot end on a step of the sign-in.
    const isInApp = target.origin === origin && !(screen && isStep(screen, target.searchParams));
    const home = isInApp ? target.pathname + target.search + target.hash : '/';
    const homeAddress = target.href;
    const start = async (flow: HostedPageFlow, isAutomatic = false, fresh?: { maxAge: 0; acrValues?: string }) => {
      const isOnScreen = matchAddress(history.read().pathname, screens) !== null;
      // A new start would drop a request that is open already: the hosted page gets that one. An ordinary page of the app
      // has none, whatever its query says.
      const isRequestOpen = isOnScreen && readParentChallengeIdFromURL() !== undefined;
      if (isRequestOpen || (flow !== 'signIn' && flow !== 'signUp')) return openHostedPage(passflow, flow, homeAddress);
      const carried = isAutomatic && flow === 'signIn' ? connectionQuery() : undefined;
      const isPrompted = isOnScreen && promptsLogin(history.read().search);
      // After a sign-out in this tab, or with prompt=login, the request asks for the credentials again, which the session
      // of a login at the server may not answer.
      const canSessionAnswer = hasConnectionAndIss(searched) && !isPrompted && !hasSignedOutHere(passflow.appId);
      const options = {
        redirectUrl: homeAddress,
        ...(flow === 'signUp' && { prompt: 'create' as const }),
        // The user is asked for the credentials again.
        ...((memory.current.asksAgain || isPrompted) && { maxAge: 0 }),
        ...fresh,
        ...(!canSessionAnswer && carried),
      };
      // The browser's Back must not stop at an address that starts a sign-in by itself.
      return goToHostedSignIn(passflow, options, isOnScreen || carried !== undefined);
    };
    // An error on any other page is the app's own.
    const cameBack = landed || (searched.has('error') && address?.pathname === home.replace(/[?#].*$/, ''));
    /** What the refused return this page still stands on says. */
    const refusal = () => (cameBack && address && history.read() === address ? errorsOf(address) : '');
    // On the sign-in's own address `connection` alone is enough.
    const isAtSignIn = address !== null && matchAddress(address.pathname, screens)?.screen === 'signin';
    const connection = isAtSignIn ? searched.get('connection') : serverConnection(searched, issuer);
    // Only while the first address stands, so it starts once. Not on a return or with an error, which could loop, not after
    // a sign-out, which would sign the user straight back in, and not when a signed-in user has to sign in again.
    const isRefused = cameBack || searched.has('error');
    const canCarry = () =>
      !isRefused && !memory.current.hasSignedOut && !memory.current.asksAgain && history.read() === address;
    const connectionQuery = () => (connection && canCarry() ? { connection } : undefined);
    const isOpenedByServer = Boolean(connection) && hasConnectionAndIss(searched) && !isRefused;
    const rememberPage = () => {
      if (isAppPage(history.read().pathname, screens) && !refusal()) rememberReturnPath();
    };
    // The same for a move the app makes itself: a link of its router, or a guard's.
    rememberLeft.current = (from) => {
      const page = new URL(from);
      const to = matchAddress(history.read().pathname, screens)?.screen;
      if ((to !== 'signin' && to !== 'signup') || !isAppPage(page.pathname, screens)) return;
      // Not after a sign-out: the page is not the next person's.
      if (isOwnMove.current || memory.current.hasSignedOut || passflow.isAuthenticated()) return;
      if (cameBack && page.searchParams.has('error')) return;
      rememberReturnPath(page.pathname + page.search + page.hash);
    };
    const goToSignIn = () => {
      rememberPage();
      navigate({ to: signInPath, search: refusal() });
    };
    return {
      history,
      navigate,
      isRequired,
      start,
      askServer: async (flow) => {
        hasStarted.current = true;
        isAskingServer.current = true;
        try {
          await start(flow, true);
        } catch {
          isAskingServer.current = false;
          render();
        }
      },
      isAskingServer,
      signIn: async () => {
        if (isSignInHosted) return start('signIn');
        isOwnMove.current = true;
        navigate({ to: signInPath, replace: true });
        isOwnMove.current = false;
      },
      remember: () => {
        const { pathname, search, hash } = window.location;
        rememberReturnPath(withoutConnection(pathname + search + hash, issuer));
      },
      mustReadIssuer: () =>
        isRequired &&
        issuer === undefined &&
        hasConnectionAndIss(searched) &&
        address !== null &&
        isAppPage(address.pathname, screens) &&
        canCarry(),
      readIssuer: () => {
        if (isReadingIssuer.current) return;
        isReadingIssuer.current = true;
        void readIssuer(passflow.url).then(setIssuer);
      },
      connectionSearch: () => {
        const query = connectionQuery();
        const iss = searched.get('iss');
        return new URLSearchParams({ ...query, ...(query && iss && { iss }) }).toString();
      },
      hasStarted,
      isUnanswered: hadStart && !cameBack && !isOpenedByServer,
      firstAddress: address,
      cameBack,
      home,
      relyingPartyId,
      signInPath,
      invitationPath: screens.routes.invitation,
      twoFactorVerifyPath: screens.routes.two_factor_verify,
      memory,
      signInAndReturn: isSignInHosted
        ? undefined
        : () => {
            signInAgain();
            goToSignIn();
          },
      context: {
        pathPrefix,
        invitationPath: flows.invitation.kind === 'screen' ? flows.invitation.path : undefined,
        // The provider's own hosted sign-in needs this address registered too. The server refuses an invitation with one
        // that is not.
        invitationCallback: isSignInHosted && flows.invitation.kind === 'redirect' ? homeAddress : undefined,
        redirectUrl: homeAddress,
        takeAskedPage: takeReturnPath,
        signInAgain,
        goToSignIn: isSignInHosted ? undefined : goToSignIn,
        startHosted: isSignInHosted
          ? (fresh) => {
              rememberPage();
              return start('signIn', false, fresh);
            }
          : undefined,
      },
    };
  }, [
    isOn,
    isRequired,
    screensKey,
    passflow,
    history,
    address,
    landed,
    hadStart,
    searched,
    issuer,
    redirectUrl,
    relyingPartyId,
  ]);
};
