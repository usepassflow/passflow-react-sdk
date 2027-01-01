import { type FC, type PropsWithChildren, useEffect, useRef, useSyncExternalStore } from 'react';
import { ScreensFlow } from '@/components/flow/passflow';
import { announceUrlChange } from '@/components/flow/passflow/flow-router';
import { SessionLoadingView } from '@/components/form/hosted-session';
import { SignInEndingScreen } from '@/components/form/signed-in';
import { WindowCover } from '@/components/ui/window-cover';
import { useAuth } from '@/hooks/use-auth';
import { useHydrated } from '@/hooks/use-hydrated';
import { useIsomorphicLayoutEffect } from '@/hooks/use-isomorphic-layout-effect';
import { usePassflow } from '@/hooks/use-passflow';
import { forgetReturnPath, hasSignedOutHere, rememberReturnPath } from '@/utils/hosted-sign-in';
import { recoveryCodesShown } from '@/utils/recovery-codes-shown';
import { parentChallengeIdOf } from '@/utils/url-params';
import { bringsConnection, bringsLink, decideGate, type GateDecision, promptsLogin } from './gate-decision';
import { HostedSignIn } from './hosted-sign-in';
import { flowOf, hashRouteTarget, matchAddress, type ResolvedScreens } from './resolve-screens';
import { errorsOf, type SignInGateState } from './use-sign-in-gate';

const noLocation = () => null;

/** The gate that moves the address of this page. Two would undo each other's moves without end. */
let mover: SignInGateState['memory'] | undefined;

type SignInGateProps = PropsWithChildren<{
  gate: SignInGateState;
  screens: ResolvedScreens;
  /** Where the server has the screens is known, or could not be read. */
  areScreensKnown: boolean;
  /** The server has not answered that for a long time. */
  areScreensLate: boolean;
  /** False for a cookie app and an app with a client secret: core refuses to start a sign-in at the server. */
  canStartSignIn: boolean;
  isDiscoveringAppId: boolean;
  /** The sign-in this page loaded with, if any, has ended, and its move is made. */
  landingSettled: boolean;
}>;

/**
 * The app, a screen, or the way to a hosted page. It shows a loading screen until the server has said where the screens
 * are. When no sign-in is required, every address that is not a screen's is the app at once, also on the server.
 */
export const SignInGate: FC<SignInGateProps> = ({
  gate,
  screens,
  areScreensKnown,
  areScreensLate,
  canStartSignIn,
  isDiscoveringAppId,
  landingSettled,
  children,
}) => {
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
  // The page loaded at the hash route of a screen.
  const hashTarget =
    isKnown && landingSettled && location === gate.firstAddress
      ? hashRouteTarget(location, window.location.hash, screens)
      : undefined;
  const isAppAddress = !hydrated || location === null || (!hashTarget && matchAddress(location.pathname, screens) === null);
  // The app is kept back while a sign-in ends: a guard in it would move the page before core has read the answer.
  const isEnding = hydrated && gate.cameBack && !landingSettled;
  // The instance is asked too: after a sign-in the address can move before `useAuth` knows of it. Not once a session
  // ended: the other tab that ended it may not have emptied the shared storage yet. Recovery codes that show belong to a
  // later session.
  const isSignedIn =
    auth.isSignedIn || ((!memory.current.hasEnded || recoveryCodesShown.current) && passflow.isAuthenticated());
  // The address may be that of a screen which only the server names. The app must not move away from it before.
  // A public page does not wait for a late answer.
  const mayWait = !areScreensKnown && (gate.isRequired || !areScreensLate);
  const mayBeScreen = hydrated && location !== null && mayWait && bringsLink(location.search, window.location.hash);
  const isPageOfApp = isAppAddress && !mayBeScreen;
  const mustReadIssuer =
    isKnown && landingSettled && !hashTarget && areScreensKnown && !isSignedIn && isPageOfApp && gate.mustReadIssuer();
  useEffect(() => {
    if (mustReadIssuer) gate.readIssuer();
  }, [mustReadIssuer, gate]);
  let decision: GateDecision | undefined;
  if (!gate.isRequired && isPageOfApp && !isEnding) decision = 'app';
  // Any other page of the app does not wait for the server's screens when the user is signed in.
  else if (isKnown && landingSettled && !hashTarget && !mustReadIssuer && (areScreensKnown || (isSignedIn && isPageOfApp))) {
    decision = decideGate({
      isSignedIn,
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
      owesSecondFactor: passflow.isTwoFactorVerificationRequired() || recoveryCodesShown.current,
      canAskServer:
        canStartSignIn &&
        (gate.isAskingServer.current ||
          (!gate.hasStarted.current && !gate.cameBack && !gate.isUnanswered && !memory.current.hasEnded)),
      hasSignedOutHere: hasSignedOutHere(passflow.appId),
    });
  }

  const { flows } = screens;
  const isSignIn = decision === 'sign-in' || decision === 'sign-in-and-remember';
  const isSignInHosted = flows.signIn.kind === 'redirect';
  const hostedFlow = typeof decision === 'object' ? decision.hosted : isSignIn && isSignInHosted ? 'signIn' : undefined;
  const isInvited = new URLSearchParams(location?.search).has('invite_token');
  const isHostedForm = hostedFlow === 'signIn' || hostedFlow === 'signUp';
  // An open request goes along at once, as a link does.
  const isLink =
    hostedFlow !== undefined &&
    (!isHostedForm || (typeof decision === 'object' && parentChallengeIdOf(location?.search ?? '') !== undefined));
  // The app shows this form itself, and the server is asked first.
  const asksServer = hostedFlow !== undefined && flows[hostedFlow].kind === 'screen';
  const { hasEnded, hasClicked } = memory.current;
  // A link or a move in the app led to a flow's own address, not this page load.
  const isAskedFor = typeof decision === 'object' && location !== gate.firstAddress;
  // A sign-in starts by itself once for each page load, and never on the one a start came back to, with its answer or
  // without, so it cannot loop. Nor after a session ended in the open page: the browser may be on its way to the hosted
  // sign-out, also when a guard of the app moves. Once the user clicked, a move is a new start.
  const canStart = isLink || (isAskedFor && hasClicked) || (!gate.cameBack && !gate.isUnanswered && !hasEnded);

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
    if (hashTarget) {
      move(hashTarget.pathname + (hashTarget.hash ?? ''), hashTarget.search);
      return;
    }
    const match = matchAddress(location.pathname, screens);
    // The form takes `connection` and its `iss` out of the address and starts SSO: the server is not asked on top of that.
    if (decision === 'flow' && match?.screen === 'signin' && bringsConnection(location.search)) gate.hasStarted.current = true;
    if (decision === 'no-page' && match) {
      console.error(
        `[passflow] The app has no page for ${flowOf(match.screen)}: its "screens" setting has no path for it, and the hosted login is off there.`,
      );
    }
    // A form on the home page: the app shows there, unless another page was asked for.
    if (decision === 'app' && !isAppAddress) {
      const askedPage = gate.context.takeAskedPage();
      if (askedPage) move(askedPage);
      else if (promptsLogin(location.search)) {
        // The login is done: the app must not turn into the form again when it changes its query.
        const query = new URLSearchParams(location.search);
        query.delete('prompt');
        move(location.pathname + window.location.hash, query.toString());
      }
    } else if (decision === 'sign-in-and-remember') gate.remember();
    // A plain visit to the home page: the page stored earlier was asked for on another visit.
    // The same for a public page: the user left the sign-in that would have opened it.
    else if ((decision === 'sign-in' || decision === 'app') && !cameBack) forgetReturnPath();
    // The hosted sign-in takes no invitation: the app's own screen accepts it afterwards.
    if (typeof decision === 'object' && isHostedForm && isInvited && flows.invitation.kind === 'screen') {
      rememberReturnPath(flows.invitation.path + location.search);
    }
    if (isSignIn && !isSignInHosted) {
      move(gate.signInPath, decision === 'sign-in' && gate.cameBack ? errorsOf(location) : gate.connectionSearch());
    } else if (decision === 'asked-page') move(gate.context.takeAskedPage() ?? gate.home);
    else if (decision === 'invitation' && gate.invitationPath) move(gate.invitationPath, location.search);
  }, [decision, location, gate, cameBack, memory, hashTarget?.pathname]);

  const isApp = decision === 'app';
  const appView = useRef<'never' | 'shown' | 'left'>('never');
  // A router of the app that a screen replaced in the middle of its move has to hear where the page is now.
  useIsomorphicLayoutEffect(() => {
    if (isApp) {
      if (appView.current === 'left') announceUrlChange();
      appView.current = 'shown';
    } else if (appView.current === 'shown') appView.current = 'left';
  }, [isApp]);

  if (isApp) return children;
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
  if (decision === 'no-page') {
    return (
      <WindowCover>
        <HostedSignIn key='no-page' start={gate.signIn} initial='setup' />
      </WindowCover>
    );
  }
  if (hostedFlow) {
    const startsNow = canStart && (isLink || isAskedFor || !gate.hasStarted.current);
    return (
      <WindowCover>
        <HostedSignIn
          key={hostedFlow}
          start={(isAutomatic) => {
            // The session of the server must not answer in place of the form.
            if (promptsLogin(location?.search ?? '')) gate.context.signInAgain();
            if (asksServer) return gate.askServer(hostedFlow);
            gate.hasStarted.current = true;
            // The button says "Sign in", also after a sign-up.
            return isAutomatic || isLink ? gate.start(hostedFlow, isAutomatic) : gate.signIn();
          }}
          initial={asksServer || startsNow ? 'starting' : hasEnded || gate.isUnanswered ? 'signed-out' : 'failed'}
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
  if (areScreensLate && !decision) {
    // Core shares one read of the settings: only a new page load asks again.
    return (
      <WindowCover>
        <HostedSignIn key='late' start={async () => window.location.reload()} initial='failed' />
      </WindowCover>
    );
  }
  if (isKnown && (!areScreensKnown || mustReadIssuer) && !decision) {
    return (
      <WindowCover>
        <SessionLoadingView />
      </WindowCover>
    );
  }
  return null;
};
