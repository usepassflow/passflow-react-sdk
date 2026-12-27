import { type FlowLocation, type FlowMatch, matchScreen } from '@/components/flow/passflow/flow-router';

export type GateInput = {
  isSignedIn: boolean;
  location: FlowLocation;
  /** The fragment of that address. */
  hash: string;
  /** What the screens' addresses start with, `''` for none. */
  prefix: string;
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
  owesSecondFactor: boolean;
  /** Signed-out users go to the hosted page, not to the forms here. */
  isHostedPage: boolean;
};

/**
 * What the provider shows: the app, the flow's screen at this address, or nothing while it moves. The moves are to the
 * sign-in (a page the user asked for is remembered first), to that remembered page, and to the invitation's own screen.
 */
export type GateDecision = 'app' | 'flow' | 'sign-in' | 'sign-in-and-remember' | 'asked-page' | 'invitation';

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

export const decideGate = (input: GateInput): GateDecision => {
  const { location, home } = input;
  const { pathname, search } = location;
  const query = new URLSearchParams(search);
  const match = matchScreen(pathname, input.prefix);
  const isForm = match?.screen === 'signin' || match?.screen === 'signup';
  const hasInvitation = query.has('invite_token');

  if (!input.isSignedIn) {
    // The hosted page takes no invitation, so an invited person signs in here.
    if (match) return input.isHostedPage && isForm && !hasInvitation ? 'sign-in' : 'flow';
    if (input.hasSignedOut) return 'sign-in';
    const isHome = pathname + search + input.hash === home || (input.cameBack && pathname === pathOf(home));
    return isHome ? 'sign-in' : 'sign-in-and-remember';
  }

  if (!match) return 'app';
  if (!isStep(match, query) || input.signedInHere || input.asksAgain) return 'flow';
  if (match.screen === 'two_factor_verify' && input.owesSecondFactor) return 'flow';
  return isForm && hasInvitation && input.isFirstAddress ? 'invitation' : 'asked-page';
};
