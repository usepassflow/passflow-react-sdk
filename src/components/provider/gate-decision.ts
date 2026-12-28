import type { FlowLocation, FlowMatch } from '@/components/flow/passflow/flow-router';
import { flowOf, type HostedPageFlow, isAppPage, matchAddress, type ResolvedScreens } from './resolve-screens';

export type GateInput = {
  isSignedIn: boolean;
  location: FlowLocation;
  /** The fragment of that address. */
  hash: string;
  screens: ResolvedScreens;
  /** A signed-out user sees nothing of the app. When it is off, only the screens' own addresses are not the app's. */
  isRequired: boolean;
  /** The path, query and fragment of `redirectUrl`. */
  home: string;
  /** This page loaded as the return of a sign-in, on the path of `redirectUrl`. */
  cameBack: boolean;
  /** The address has not moved since this page loaded. */
  isFirstAddress: boolean;
  /** The last session ended by a sign-out or for another user, so its pages are not the next person's. */
  hasSignedOut: boolean;
  /** This tab's own sign-in just ended on this address. */
  signedInHere: boolean;
  /** The signed-in user asked for the sign-in form. */
  asksAgain: boolean;
  /** The second factor is owed, or the recovery codes of its first setup show. */
  owesSecondFactor: boolean;
};

/**
 * What the provider shows: the app, the flow's screen at this address, or nothing while it moves. The moves are to the
 * hosted page of the flow at this address, to the sign-in (a page the user asked for is remembered first), to that
 * remembered page, and to the invitation's own address.
 */
export type GateDecision =
  | 'app'
  | 'flow'
  | 'sign-in'
  | 'sign-in-and-remember'
  | 'asked-page'
  | 'invitation'
  | { hosted: HostedPageFlow };

const pathOf = (address: string) => address.replace(/[?#].*$/, '');

/**
 * Whether the screen is a step of a sign-in, which is only for a signed-out user. The others are links that carry their
 * own token and open for everybody. A code typed here has `type` in its address, a code opened from a mail has not.
 */
export const isStep = ({ screen }: FlowMatch, query: URLSearchParams): boolean => {
  switch (screen) {
    case 'signin':
    case 'signup':
    case 'verify_magic_link':
    case 'forgot_password':
    case 'forgot_password_success':
    case 'two_factor_verify':
      return true;
    case 'verify_otp':
      return query.has('type') && query.get('flow') !== 'approval';
    default:
      return false;
  }
};

/** What answers a screen's address: our own screens, or the hosted page of its flow. */
const answerOf = (
  { screen }: FlowMatch,
  hasInvitation: boolean,
  { flows }: ResolvedScreens,
): 'flow' | { hosted: HostedPageFlow } => {
  const flow = flowOf(screen);
  if (!flow || flow === 'pushApproval' || flows[flow].kind !== 'redirect') return 'flow';
  // The hosted sign-in takes no invitation, the hosted invitation page does.
  const isInvited = hasInvitation && (flow === 'signIn' || flow === 'signUp') && flows.invitation.kind === 'redirect';
  return { hosted: isInvited ? 'invitation' : flow };
};

export const decideGate = (input: GateInput): GateDecision => {
  const { location, home, screens } = input;
  const { pathname, search } = location;
  const query = new URLSearchParams(search);
  const match = matchAddress(pathname, screens);
  const isForm = match?.screen === 'signin' || match?.screen === 'signup';
  const hasInvitation = query.has('invite_token');

  if (!match && !input.isRequired) return 'app';

  if (!input.isSignedIn) {
    if (match) return answerOf(match, hasInvitation, screens);
    if (input.hasSignedOut || !isAppPage(pathname, screens)) return 'sign-in';
    const isHome = pathname + search + input.hash === home || (input.cameBack && pathname === pathOf(home));
    return isHome ? 'sign-in' : 'sign-in-and-remember';
  }

  if (!match) return 'app';
  const answer = answerOf(match, hasInvitation, screens);
  if (!isStep(match, query) || input.asksAgain) return answer;
  // The app may show a form on its home page: there is no other page to move to.
  const isHome = pathname === pathOf(home);
  if (input.signedInHere && answer === 'flow' && !isHome) return 'flow';
  if (match.screen === 'two_factor_verify' && input.owesSecondFactor) return 'flow';
  const canAccept = hasInvitation && screens.flows.invitation.kind !== 'disabled';
  if (isForm && canAccept && input.isFirstAddress) return 'invitation';
  return isHome ? 'app' : 'asked-page';
};
