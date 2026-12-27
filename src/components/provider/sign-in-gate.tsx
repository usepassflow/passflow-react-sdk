import { type FC, type PropsWithChildren, useRef, useSyncExternalStore } from 'react';
import { PassflowFlow } from '@/components/flow/passflow';
import type { FlowLocation } from '@/components/flow/passflow/flow-router';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { WindowCover } from '@/components/ui/window-cover';
import { useAuth } from '@/hooks/use-auth';
import { useHydrated } from '@/hooks/use-hydrated';
import { useIsomorphicLayoutEffect } from '@/hooks/use-isomorphic-layout-effect';
import { usePassflow } from '@/hooks/use-passflow';
import { rememberReturnPath } from '@/utils/hosted-sign-in';
import { decideGate, type GateDecision } from './gate-decision';
import type { SignInGateState } from './use-sign-in-gate';

const noLocation = () => null;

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
  const decision: GateDecision | undefined =
    isKnown && landingSettled
      ? decideGate({
          // The instance is asked too: `useAuth` reads a replaced one only after the render.
          isSignedIn: auth.isSignedIn || passflow.isAuthenticated(),
          location,
          hash: window.location.hash,
          prefix: gate.context.pathPrefix,
          home: gate.home,
          cameBack: gate.cameBack,
          isFirstAddress: location === gate.firstAddress,
          hasSignedOut: memory.current.hasSignedOut,
          signedInHere: location === memory.current.signedInAt,
          asksAgain: memory.current.asksAgain,
          owesSecondFactor: passflow.isTwoFactorVerificationRequired(),
          isHostedPage: false,
        })
      : undefined;

  useIsomorphicLayoutEffect(() => {
    // StrictMode runs this twice: the second time the address has moved already.
    if (!location || history.read() !== location) return;
    const move = (to: string, search?: string) => gate.navigate({ to, search, replace: true });
    if (decision === 'sign-in-and-remember') rememberReturnPath();
    if (decision === 'sign-in' || decision === 'sign-in-and-remember') {
      move(gate.signInPath, decision === 'sign-in' && gate.cameBack ? errorsOf(location) : undefined);
    } else if (decision === 'asked-page') move(gate.context.takeAskedPage() ?? gate.home);
    else if (decision === 'invitation') move(gate.invitationPath, location.search);
  }, [decision, location, gate]);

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
  if (isKnown && !landingSettled) {
    return (
      <WindowCover>
        <SignInEndingScreen ending='checking' onRetry={() => undefined} />
      </WindowCover>
    );
  }
  return null;
};
