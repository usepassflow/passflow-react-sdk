import type { FlowLocation, FlowMatch } from '@/components/flow/passflow/flow-router';
import { readRecoveryLink } from '@/utils/recovery-link';
import { isEmailedLink, parentChallengeIdOf, unescapeAmpersands } from '@/utils/url-params';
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
  /** The server may be asked for its shared session before a form shows: this page load has not asked yet, or is asking. */
  canAskServer?: boolean;
  /** Nobody signed in since a sign-out in this tab, also on an earlier page: a request to the server asks for the credentials. */
  hasSignedOutHere?: boolean;
};

/**
 * What the provider shows: the app, the flow's screen at this address, that this flow has no page, or nothing while it
 * moves. The moves are to the hosted page of the flow at this address, to the sign-in (a page the user asked for is
 * remembered first), to that remembered page, and to the invitation's own address. `hosted` with a flow the app shows
 * itself asks the server first: it answers for a user it knows, or sends the browser back here with a request.
 */
export type GateDecision =
  | 'app'
  | 'flow'
  | 'no-page'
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

/** What answers a screen's address: our own screens, the hosted page of its flow, or nobody. */
const answerOf = (
  { screen }: FlowMatch,
  hasInvitation: boolean,
  { flows }: ResolvedScreens,
): 'flow' | 'no-page' | { hosted: HostedPageFlow } => {
  const flow = flowOf(screen);
  if (flow && flows[flow].kind === 'missing') return 'no-page';
  if (!flow || flow === 'pushApproval' || flows[flow].kind !== 'redirect') return 'flow';
  // The hosted sign-in takes no invitation, the hosted invitation page does.
  const isInvited = hasInvitation && (flow === 'signIn' || flow === 'signUp') && flows.invitation.kind === 'redirect';
  return { hosted: isInvited ? 'invitation' : flow };
};

/** Whether the server sends a browser with a sign-in request to this form of the app. */
const isServerForm = (form: 'signIn' | 'signUp', { flows }: ResolvedScreens): boolean => {
  const flow = flows[form];
  return flow.kind === 'screen' && flow.isServerAddress === true;
};

/** The address brings something its form has to answer, so the form shows at once. */
const bringsWork = (search: string): boolean => {
  const query = new URLSearchParams(unescapeAmpersands(search));
  return parentChallengeIdOf(search) !== undefined || ['challenge_id', 'invite_token', 'error'].some((name) => query.has(name));
};

/** `connection` with `iss` beside it, as the server writes them when it opens the app after a login there. Nothing here checks who wrote them. */
export const hasConnectionAndIss = (query: URLSearchParams): boolean => Boolean(query.get('connection') && query.get('iss'));

/** Whether the server is asked before the app shows this form. */
const asksServerFirst = (form: 'signIn' | 'signUp', search: string, hasSignedOutHere: boolean, screens: ResolvedScreens) => {
  if (bringsWork(search)) return false;
  const query = new URLSearchParams(unescapeAmpersands(search));
  if (!query.has('connection')) return isServerForm(form, screens);
  // The session of the login at the server answers. The form would start SSO, and an app with a second factor would ask for
  // a second code.
  return hasConnectionAndIss(query) && !hasSignedOutHere && form === 'signIn' && screens.flows.signIn.kind === 'screen';
};

/** The sign-in form starts SSO from this address by itself. */
export const bringsConnection = (search: string): boolean => {
  const query = new URLSearchParams(unescapeAmpersands(search));
  return Boolean(query.get('connection')) && !query.get('error');
};

/** prompt=login always shows the login form, also to a person who is signed in. */
export const promptsLogin = (search: string): boolean => new URLSearchParams(search).get('prompt') === 'login';

/** The address, or a hash route in it, has what an emailed link or a sign-in request brings. */
export const bringsLink = (search: string, hash: string): boolean => {
  const address = `${search}&${hash.replace(/^[^?&]*[?&]?/, '')}`;
  const query = new URLSearchParams(unescapeAmpersands(address));
  return (
    parentChallengeIdOf(address) !== undefined ||
    ['token', 'invite_token', 'challenge_id', 'recovery_token'].some((name) => query.has(name)) ||
    // A plain fragment, whose first param the address above leaves out.
    readRecoveryLink('', hash) !== undefined
  );
};

export const decideGate = (input: GateInput): GateDecision => {
  const { location, home, screens } = input;
  const { pathname, search } = location;
  const query = new URLSearchParams(search);
  const match = matchAddress(pathname, screens);
  const isForm = match?.screen === 'signin' || match?.screen === 'signup';
  const hasInvitation = query.has('invite_token');

  if (!match && !input.isRequired) return 'app';

  const opened = (found: FlowMatch): GateDecision => {
    const form = found.screen === 'signup' ? 'signUp' : 'signIn';
    const asksFirst = isForm && input.canAskServer && asksServerFirst(form, search, input.hasSignedOutHere === true, screens);
    return asksFirst ? { hosted: form } : answerOf(found, hasInvitation, screens);
  };

  if (!input.isSignedIn) {
    if (match) return opened(match);
    if (input.hasSignedOut || !isAppPage(pathname, screens)) return 'sign-in';
    const isHome = pathname + search + input.hash === home || (input.cameBack && pathname === pathOf(home));
    return isHome ? 'sign-in' : 'sign-in-and-remember';
  }

  if (!match) return 'app';
  if (input.asksAgain) return opened(match);
  const answer = answerOf(match, hasInvitation, screens);
  if (!isStep(match, query)) return answer;
  // An emailed link opens for everybody. So does every step under a request the server sent here: it asks for a sign-in,
  // whoever is signed in to this app.
  const isAskedByServer =
    parentChallengeIdOf(search) !== undefined && (isServerForm('signIn', screens) || isServerForm('signUp', screens));
  if (isAskedByServer || (answer === 'flow' && match.screen === 'signin' && isEmailedLink(search))) return answer;
  // The app may show a form on its home page: there is no other page to move to.
  const isHome = pathname === pathOf(home);
  if (input.signedInHere && answer === 'flow' && !isHome) return 'flow';
  if (match.screen === 'two_factor_verify' && input.owesSecondFactor) return 'flow';
  if (promptsLogin(search) && !input.signedInHere) return opened(match);
  const canAccept = hasInvitation && screens.flows.invitation.kind !== 'disabled';
  if (isForm && canAccept && input.isFirstAddress) return 'invitation';
  return isHome ? 'app' : 'asked-page';
};
