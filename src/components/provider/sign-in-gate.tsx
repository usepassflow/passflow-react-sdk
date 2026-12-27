import { type FC, type PropsWithChildren, useRef, useSyncExternalStore } from 'react';
import { PassflowFlow } from '@/components/flow/passflow';
import { type FlowLocation, matchScreen } from '@/components/flow/passflow/flow-router';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { WindowCover } from '@/components/ui/window-cover';
import { useAuth } from '@/hooks/use-auth';
import { useHydrated } from '@/hooks/use-hydrated';
import { useIsomorphicLayoutEffect } from '@/hooks/use-isomorphic-layout-effect';
import { usePassflow } from '@/hooks/use-passflow';
import { forgetReturnPath, rememberReturnPath } from '@/utils/hosted-sign-in';
import { decideGate, type GateDecision } from './gate-decision';
import { HostedSignIn } from './hosted-sign-in';
import type { SignInGateState } from './use-sign-in-gate';

const noLocation = () => null;

/** The gate that moves the address of this page. Two would undo each other's moves without end. */
let mover: SignInGateState['memory'] | undefined;

/** What a refused return says, for the sign-in form to show. */
const errorsOf = (location: FlowLocation): string => {
  const from = new URLSearchParams(location.search);
  const to = new URLSearchParams();
  for (const name of ['error', 'message']) {
    const value = from.get(name);
    if (value) to.set(name, value);
  }
  return to.toString();
};

type SignInGateProps = PropsWithChildren<{
  gate: SignInGateState;
  isDiscoveringAppId: boolean;
  /** The sign-in this page loaded with, if any, has ended, and its move is made. */
  landingSettled: boolean;
}>;

/** The app for a signed-in user, else the sign-in. It renders nothing until it knows which. */
export const SignInGate: FC<SignInGateProps> = ({ gate, isDiscoveringAppId, landingSettled, children }) => {
  const passflow = usePassflow();
  const hydrated = useHydrated();
  const auth = useAuth();
  const { history, memory } = gate;
  const location = useSyncExternalStore(history.subscribe, history.read, noLocation);
  // Only the first search counts: a screen that shows its failure searches again.
  const hasSearched = useRef(false);
  hasSearched.current ||= !isDiscoveringAppId;

  const isKnown = hydrated && location !== null && hasSearched.current;
  // Once that session ended, a page on the same path is one the user asked for.
  const cameBack = gate.cameBack && !memory.current.hasEnded;
  const decision: GateDecision | undefined =
    isKnown && landingSettled
      ? decideGate({
          // The instance is asked too: after a sign-in the address can move before `useAuth` knows of it. Not once a
          // session ended: the other tab that ended it may not have emptied the shared storage yet.
          isSignedIn: auth.isSignedIn || (!memory.current.hasEnded && passflow.isAuthenticated()),
          location,
          hash: window.location.hash,
          prefix: gate.context.pathPrefix,
          home: gate.home,
          cameBack,
          isFirstAddress: location === gate.firstAddress,
          hasSignedOut: memory.current.hasSignedOut,
          signedInHere: location === memory.current.signedInAt,
          asksAgain: memory.current.asksAgain,
          owesSecondFactor: passflow.isTwoFactorVerificationRequired(),
          isHostedPage: gate.hosted !== undefined,
        })
      : undefined;

  useIsomorphicLayoutEffect(() => {
    if (mover) {
      console.error(
        '[passflow] Only one PassflowProvider on a page can ask for the sign-in. Set signInRequired={false} on the others.',
      );
      return;
    }
    mover = memory;
    return () => {
      mover = undefined;
    };
  }, [memory]);

  useIsomorphicLayoutEffect(() => {
    // StrictMode runs this twice: the second time the address has moved already.
    if (mover !== memory || !location || history.read() !== location) return;
    const move = (to: string, search?: string) => gate.navigate({ to, search, replace: true });
    if (decision === 'sign-in-and-remember') rememberReturnPath();
    // A plain visit to the home page: the page stored earlier was asked for on another visit.
    else if (decision === 'sign-in' && !cameBack && !matchScreen(location.pathname, gate.context.pathPrefix))
      forgetReturnPath();
    if (decision === 'sign-in' || decision === 'sign-in-and-remember') {
      if (gate.hosted) return;
      move(gate.signInPath, decision === 'sign-in' && gate.cameBack ? errorsOf(location) : undefined);
    } else if (decision === 'asked-page') move(gate.context.takeAskedPage() ?? gate.home);
    else if (decision === 'invitation') move(gate.invitationPath, location.search);
  }, [decision, location, gate, cameBack, memory]);

  if (decision === 'app') return children;
  if (decision === 'flow') {
    return (
      <WindowCover>
        <PassflowFlow
          pathPrefix={gate.context.pathPrefix}
          redirectUrl={gate.context.redirectUrl}
          relyingPartyId={gate.relyingPartyId}
        />
      </WindowCover>
    );
  }
  if (gate.hosted && (decision === 'sign-in' || decision === 'sign-in-and-remember')) {
    const { start, hasStarted, isUnanswered } = gate.hosted;
    const { hasEnded } = memory.current;
    // It starts by itself once for each page load, and never on the one a start came back to, with its answer or without,
    // so it cannot loop. Nor after a session ended in the open page: the browser may be on its way to the hosted sign-out.
    const canStart = !gate.cameBack && !isUnanswered && !hasStarted.current && !hasEnded;
    return (
      <WindowCover>
        <HostedSignIn
          start={() => {
            hasStarted.current = true;
            return start();
          }}
          initial={canStart ? 'starting' : hasEnded || isUnanswered ? 'signed-out' : 'failed'}
        />
      </WindowCover>
    );
  }
  if (isKnown && !landingSettled) {
    return (
      <WindowCover>
        <SignInEndingScreen ending='checking' onRetry={() => undefined} />
      </WindowCover>
    );
  }
  return null;
};
