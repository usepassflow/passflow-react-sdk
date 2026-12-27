import { type Passflow, PassflowEvent, type PassflowEventPayload, type PassflowSubscriber } from '@passflow/core';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  createBrowserHistory,
  type FlowHistory,
  type FlowLocation,
  matchScreen,
  navigateThrough,
  normalizePrefix,
  screenPath,
} from '@/components/flow/passflow/flow-router';
import type { NavigateFunction, NavigationContextType } from '@/context';
import { forgetReturnPath, goToHostedSignIn, rememberReturnPath, takeReturnPath } from '@/utils/hosted-sign-in';
import { inAppPath } from '@/utils/is-sign-in-page';
import { hasStoredHostedStart } from '@/utils/second-factor';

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
};

export type SignInGateState = {
  history: FlowHistory;
  /** Moves the address in the app, with no page load, also while no flow is mounted. */
  navigate: NavigateFunction;
  firstAddress: FlowLocation | null;
  /** Set when a signed-out user goes to the hosted sign-in page, not to the forms here. */
  hosted?: {
    start: () => Promise<void>;
    /** The start that needs no click has run on this page load. It is never cleared. */
    hasStarted: { current: boolean };
    /** This page loaded while an earlier start had no answer: a server may drop it, and starting again would loop. */
    isUnanswered: boolean;
  };
  /** This page loaded as the return of a sign-in. */
  cameBack: boolean;
  /** The path, query and fragment of `redirectUrl`. */
  home: string;
  relyingPartyId?: string;
  signInPath: string;
  invitationPath: string;
  twoFactorVerifyPath: string;
  /** A ref: a move of the address renders before a state set in the same call would. */
  memory: { current: GateMemory };
  /** The user must sign in again and then come back to this page. Not set with `hosted`: a step-up starts that sign-in through `context`. */
  signInAndReturn?: () => void;
  /** For the screens. */
  context: NonNullable<NavigationContextType['gate']>;
};

type SignInGateOptions = {
  isOn: boolean;
  isHostedPage: boolean;
  passflow: Passflow;
  /** The address this page loaded with, read before core cleans it. */
  arrival: { history: FlowHistory; address: FlowLocation | null };
  /** This page loaded as the return of a sign-in this tab started, or with tokens. */
  landed: boolean;
  pathPrefix?: string;
  redirectUrl?: string;
  relyingPartyId?: string;
};

export const readArrival = (): SignInGateOptions['arrival'] => {
  const history = createBrowserHistory();
  return { history, address: typeof window === 'undefined' ? null : history.read() };
};

/** What the provider needs to ask for a sign-in by itself. Undefined when it does not. */
export const useSignInGate = ({
  isOn,
  isHostedPage,
  passflow,
  arrival,
  landed,
  pathPrefix,
  redirectUrl = '/',
  relyingPartyId,
}: SignInGateOptions): SignInGateState | undefined => {
  const memory = useRef<GateMemory>({ signedInAt: null, asksAgain: false, hasSignedOut: false, hasEnded: false });
  const hasStarted = useRef(false);
  const [, render] = useReducer((count: number) => count + 1, 0);
  const { history, address } = arrival;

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
          };
        } else {
          const isOver =
            eventType === PassflowEvent.SignOut ||
            (payload as PassflowEventPayload[PassflowEvent.SessionExpired] | undefined)?.reason === 'identity_changed';
          if (isOver) forgetReturnPath();
          memory.current = {
            signedInAt: null,
            asksAgain: false,
            hasSignedOut: isOver || memory.current.hasSignedOut,
            hasEnded: true,
          };
          // App code can move the address right after its sign-out, and an app router tells nobody. Look once more then.
          setTimeout(render);
        }
        render();
      },
    };
    passflow.subscribe(subscriber, [PassflowEvent.SignIn, PassflowEvent.SignOut, PassflowEvent.SessionExpired]);
    return () => passflow.unsubscribe(subscriber);
  }, [isOn, passflow, history]);

  const [hadStart] = useState(hasStoredHostedStart);
  const [searched] = useState(() => new URLSearchParams(address?.search));
  return useMemo(() => {
    if (!isOn) return undefined;
    const prefix = normalizePrefix(pathPrefix);
    const signInPath = screenPath('signin', prefix);
    const navigate = navigateThrough(history);
    const signInAgain = () => {
      memory.current = { ...memory.current, asksAgain: true };
    };
    // A server render shows nothing that depends on them.
    const isServer = typeof window === 'undefined';
    const home = isServer ? '/' : (inAppPath(redirectUrl) ?? '/');
    const homeAddress = isServer ? redirectUrl : new URL(redirectUrl, window.location.origin).href;
    const start = () => goToHostedSignIn(passflow, { redirectUrl: homeAddress });
    const rememberPage = () => {
      if (!matchScreen(history.read().pathname, prefix)) rememberReturnPath();
    };
    // An error on any other page is the app's own.
    const cameBack = landed || (searched.has('error') && address?.pathname === home.replace(/[?#].*$/, ''));
    return {
      history,
      navigate,
      hosted: isHostedPage ? { start, hasStarted, isUnanswered: hadStart && !cameBack } : undefined,
      firstAddress: address,
      cameBack,
      home,
      relyingPartyId,
      signInPath,
      invitationPath: screenPath('invitation', prefix),
      twoFactorVerifyPath: screenPath('two_factor_verify', prefix),
      memory,
      signInAndReturn: isHostedPage
        ? undefined
        : () => {
            signInAgain();
            rememberPage();
            navigate({ to: signInPath });
          },
      context: {
        pathPrefix: prefix,
        redirectUrl: homeAddress,
        takeAskedPage: takeReturnPath,
        signInAgain,
        startHosted: isHostedPage
          ? () => {
              rememberPage();
              return start();
            }
          : undefined,
      },
    };
  }, [isOn, isHostedPage, passflow, history, address, landed, hadStart, searched, pathPrefix, redirectUrl, relyingPartyId]);
};
