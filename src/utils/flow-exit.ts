import { parseToken } from '@passflow/core';
import {
  createBrowserHistory,
  createHashHistory,
  detectPrefix,
  type FlowLocation,
  normalizePrefix,
  screenPath,
  withQuestionMark,
} from '@/components/flow/passflow/flow-router';
import { getUrlErrors } from './get-url-errors';
import { leaveSearch, withPromptLogin } from './hosted-entry';
import { signInSearch, withoutRedirectErrors } from './second-factor';
import { undefinedOnCatch } from './undefined-on-catch';
import { isEmailedLink, readParentChallengeIdFromURL } from './url-params';

/** A `redirectto` that carries an error itself would bring the error screen back. */
const withoutFailedTarget = (search: string): string => {
  const params = new URLSearchParams(search);
  const target = params.get('redirectto');
  if (target && getUrlErrors(target).error) params.delete('redirectto');
  return params.toString();
};

/** The form cannot sign in with an invitation it cannot read. */
const withoutUnreadableInvitation = (search: string): string => {
  const params = new URLSearchParams(search);
  const token = params.get('invite_token');
  if (token !== null && !undefinedOnCatch(parseToken)(token)) params.delete('invite_token');
  return params.toString();
};

/** Where the flow is now: the location the app passes, else its own. A memory flow has no address. */
export const flowAddress = (
  routerType: 'browser' | 'hash' | 'memory',
  appLocation?: FlowLocation,
): FlowLocation | undefined => {
  if (appLocation) return appLocation;
  if (routerType === 'memory') return undefined;
  return (routerType === 'hash' ? createHashHistory() : createBrowserHistory()).read();
};

/** The sign-in form of the flow at `location`, without the error and what belonged to the failed attempt. */
export const signInAddress = (
  { pathname, search }: FlowLocation,
  pathPrefix: string | undefined,
  judgesSession: boolean,
  signInPath?: string,
): FlowLocation => {
  const prefix = pathPrefix === undefined ? detectPrefix(pathname) : normalizePrefix(pathPrefix);
  // A live session of another person must not finish the request of an emailed link that failed.
  const isLinkOfRequest = isEmailedLink(search) && readParentChallengeIdFromURL() !== undefined;
  const kept = isLinkOfRequest ? withPromptLogin(signInSearch(search)) : signInSearch(search);
  const fresh = judgesSession ? leaveSearch(search) : kept;
  return {
    pathname: signInPath ?? screenPath('signin', prefix),
    search: withQuestionMark(withoutFailedTarget(withoutUnreadableInvitation(fresh))),
  };
};

/** Takes the redirect's error out of the page's own address, with no page load. */
export const cleanPageAddress = (fragment = window.location.hash): void => {
  const { origin, pathname, search } = window.location;
  const cleaned = withQuestionMark(withoutFailedTarget(withoutRedirectErrors(search)));
  // With the origin: a path that starts with // would name another host.
  window.history.replaceState(window.history.state, '', `${origin}${pathname}${cleaned}${fragment}`);
};
