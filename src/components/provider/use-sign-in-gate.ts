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
import { forgetReturnPath, rememberReturnPath, takeReturnPath } from '@/utils/hosted-sign-in';
import { inAppPath } from '@/utils/is-sign-in-page';

/** What happened to the session on this page load, as far as the address alone does not tell. */
type GateMemory = {
  /** Where this tab's own sign-in ended. It stops counting when the address moves. */
  signedInAt: FlowLocation | null;
  /** The signed-in user asked for the sign-in form. The next change of the session ends that. */
  asksAgain: boolean;
  /** The last session ended by a sign-out or for another user. */
  hasSignedOut: boolean;
};

export type SignInGateState = {
  history: FlowHistory;
  /** Moves the address in the app, with no page load, also while no flow is mounted. */
  navigate: NavigateFunction;
  firstAddress: FlowLocation | null;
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
  /** The user must sign in again and then come back to this page. */
  signInAndReturn: () => void;
  /** For the screens. */
  context: NonNullable<NavigationContextType['gate']>;
};

type SignInGateOptions = {
  isOn: boolean;
  passflow: Passflow;
  /** The address this page loaded with, read before core cleans it. */
  arrival: { history: FlowHistory; address: FlowLocation | null };
  /** This page loaded as a sign-in landing. */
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
  passflow,
  arrival,
  landed,
  pathPrefix,
  redirectUrl = '/',
  relyingPartyId,
}: SignInGateOptions): SignInGateState | undefined => {
  const memory = useRef<GateMemory>({ signedInAt: null, asksAgain: false, hasSignedOut: false });
  const [, render] = useReducer((count: number) => count + 1, 0);
  const { history, address } = arrival;

  useEffect(() => {
    if (!isOn) return;
    const subscriber: PassflowSubscriber = {
      onAuthChange: (eventType, payload) => {
        if (eventType === PassflowEvent.SignIn || eventType === PassflowEvent.Register) {
          const isHere = (payload as PassflowEventPayload[PassflowEvent.SignIn] | undefined)?.origin !== 'other-tab';
          memory.current = { signedInAt: isHere ? history.read() : null, asksAgain: false, hasSignedOut: false };
        } else {
          const isOver =
            eventType === PassflowEvent.SignOut ||
            (payload as PassflowEventPayload[PassflowEvent.SessionExpired] | undefined)?.reason === 'identity_changed';
          if (isOver) forgetReturnPath();
          memory.current = { signedInAt: null, asksAgain: false, hasSignedOut: isOver || memory.current.hasSignedOut };
          // App code can move the address right after its sign-out, and an app router tells nobody. Look once more then.
          setTimeout(render);
        }
        render();
      },
    };
    passflow.subscribe(subscriber, [
      PassflowEvent.SignIn,
      PassflowEvent.Register,
      PassflowEvent.SignOut,
      PassflowEvent.SessionExpired,
    ]);
    return () => passflow.unsubscribe(subscriber);
  }, [isOn, passflow, history]);

  const [searched] = useState(() => new URLSearchParams(address?.search));
  return useMemo(() => {
    if (!isOn) return undefined;
    const prefix = normalizePrefix(pathPrefix);
    const signInPath = screenPath('signin', prefix);
    const navigate = navigateThrough(history);
    const signInAgain = () => {
      memory.current = { ...memory.current, asksAgain: true };
    };
    return {
      history,
      navigate,
      firstAddress: address,
      cameBack: landed || searched.has('error'),
      home: inAppPath(redirectUrl) ?? '/',
      relyingPartyId,
      signInPath,
      invitationPath: screenPath('invitation', prefix),
      twoFactorVerifyPath: screenPath('two_factor_verify', prefix),
      memory,
      signInAndReturn: () => {
        signInAgain();
        if (!matchScreen(history.read().pathname, prefix)) rememberReturnPath();
        navigate({ to: signInPath });
      },
      context: {
        pathPrefix: prefix,
        redirectUrl: typeof window === 'undefined' ? redirectUrl : new URL(redirectUrl, window.location.origin).href,
        takeAskedPage: takeReturnPath,
        signInAgain,
      },
    };
  }, [isOn, history, address, landed, searched, pathPrefix, redirectUrl, relyingPartyId]);
};
