import { type FC, type PropsWithChildren, useRef, useSyncExternalStore } from 'react';
import { ScreensFlow } from '@/components/flow/passflow';
import type { FlowLocation } from '@/components/flow/passflow/flow-router';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { WindowCover } from '@/components/ui/window-cover';
import { useAuth } from '@/hooks/use-auth';
import { useHydrated } from '@/hooks/use-hydrated';
import { useIsomorphicLayoutEffect } from '@/hooks/use-isomorphic-layout-effect';
import { usePassflow } from '@/hooks/use-passflow';
import { forgetReturnPath, rememberReturnPath } from '@/utils/hosted-sign-in';
import { decideGate, type GateDecision } from './gate-decision';
import { HostedSignIn } from './hosted-sign-in';
import { matchAddress, type ResolvedScreens } from './resolve-screens';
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
  screens: ResolvedScreens;
  isDiscoveringAppId: boolean;
  /** The sign-in this page loaded with, if any, has ended, and its move is made. */
  landingSettled: boolean;
}>;

/**
 * The app, a screen, or the way to a hosted page. While a sign-in is required it renders nothing until it knows which.
 * When it is not, every address that is not a screen's is the app at once, also on the server.
 */
export const SignInGate: FC<SignInGateProps> = ({ gate, screens, isDiscoveringAppId, landingSettled, children }) => {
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
  const isAppAddress = !hydrated || location === null || matchAddress(location.pathname, screens) === null;
  let decision: GateDecision | undefined;
  if (!gate.isRequired && isAppAddress) decision = 'app';
  else if (isKnown && landingSettled) {
    decision = decideGate({
      // The instance is asked too: after a sign-in the address can move before `useAuth` knows of it. Not once a
      // session ended: the other tab that ended it may not have emptied the shared storage yet.
      isSignedIn: auth.isSignedIn || (!memory.current.hasEnded && passflow.isAuthenticated()),
      location,
      hash: window.location.hash,
      screens,
      isRequired: gate.isRequired,
      home: gate.home,
      cameBack,
      isFirstAddress: location === gate.firstAddress,
      hasSignedOut: memory.current.hasSignedOut,
      signedInHere: location === memory.current.signedInAt,
      asksAgain: memory.current.asksAgain,
      owesSecondFactor: passflow.isTwoFactorVerificationRequired(),
    });
  }

  const { flows } = screens;
  const isSignIn = decision === 'sign-in' || decision === 'sign-in-and-remember';
  const isSignInHosted = flows.signIn.kind === 'redirect';
  const hostedFlow = typeof decision === 'object' ? decision.hosted : isSignIn && isSignInHosted ? 'signIn' : undefined;
  const isInvited = new URLSearchParams(location?.search).has('invite_token');
  const isLink = hostedFlow !== undefined && hostedFlow !== 'signIn' && hostedFlow !== 'signUp';
  const { hasEnded } = memory.current;
  // A link or a move in the app led to a flow's own address, not this page load.
  const isAskedFor = typeof decision === 'object' && location !== gate.firstAddress;
  // A sign-in starts by itself once for each page load, and never on the one a start came back to, with its answer or
  // without, so it cannot loop. Nor after a session ended in the open page: the browser may be on its way to the hosted
  // sign-out. A sign-up the user asks for in the app always starts.
  const canStart =
    isLink ||
    (isAskedFor && (hostedFlow === 'signUp' || !gate.isUnanswered)) ||
    (!gate.cameBack && !gate.isUnanswered && !hasEnded);
  // The user came back from the hosted sign-up: the app has a sign-in of its own to show.
  const leavesSignUp = hostedFlow === 'signUp' && !canStart && !isSignInHosted;

  useIsomorphicLayoutEffect(() => {
    if (mover) {
      console.error(
        '[passflow] Only one PassflowProvider on a page can ask for the sign-in. Set signInRequired={false} on the others, with no screens.',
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
    else if (decision === 'sign-in' && !cameBack) forgetReturnPath();
    // The hosted sign-in takes no invitation: the app's own screen accepts it afterwards.
    if (typeof decision === 'object' && !isLink && isInvited && flows.invitation.kind === 'screen') {
      rememberReturnPath(flows.invitation.path + location.search);
    }
    if (isSignIn && !isSignInHosted) {
      move(gate.signInPath, decision === 'sign-in' && gate.cameBack ? errorsOf(location) : undefined);
    } else if (leavesSignUp) move(gate.signInPath);
    else if (decision === 'asked-page') move(gate.context.takeAskedPage() ?? gate.home);
    else if (decision === 'invitation' && gate.invitationPath) move(gate.invitationPath, location.search);
  }, [decision, location, gate, cameBack, memory]);

  if (decision === 'app') return children;
  if (decision === 'flow') {
    return (
      <WindowCover>
        <ScreensFlow
          screens={screens}
          pathPrefix={gate.context.pathPrefix}
          redirectUrl={gate.context.redirectUrl}
          relyingPartyId={gate.relyingPartyId}
        />
      </WindowCover>
    );
  }
  if (hostedFlow && !leavesSignUp) {
    const startsNow = canStart && (isLink || isAskedFor || !gate.hasStarted.current);
    return (
      <WindowCover>
        <HostedSignIn
          key={hostedFlow}
          start={() => {
            gate.hasStarted.current = true;
            return gate.start(hostedFlow);
          }}
          initial={startsNow ? 'starting' : hasEnded || gate.isUnanswered ? 'signed-out' : 'failed'}
          onRestored={
            hostedFlow === 'signUp' && !isSignInHosted ? () => gate.navigate({ to: gate.signInPath, replace: true }) : undefined
          }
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
