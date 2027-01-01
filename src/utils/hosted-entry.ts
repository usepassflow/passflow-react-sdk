import type { TargetVerdict } from './hosted-target';
import { freshSignInSearch } from './second-factor';
import { readParentChallengeIdFromURL } from './url-params';

export type HostedEntryInput = {
  hasUrlError: boolean;
  /** pending: the exchange runs, or a second factor is owed. signed-in: the landing finished here. */
  landing: 'none' | 'pending' | 'email-code' | 'failed' | 'signed-in';
  target: TargetVerdict['kind'];
  promptLogin: boolean;
  /** The session the page was loaded with, not the live one. */
  session: 'loading' | 'signed-out' | 'signed-in' | 'error';
  hasInviteToken: boolean;
};

export type HostedEntry =
  | 'form'
  | 'pending'
  | 'landing-failed'
  | 'start-from-app'
  | 'loading'
  | 'session-error'
  | 'invitation'
  | 'finish';

/** What the sign-in route shows. The first line that matches decides, so the order matters. */
export const hostedEntry = (input: HostedEntryInput): HostedEntry => {
  const { hasUrlError, landing, target, promptLogin, session, hasInviteToken } = input;
  if (hasUrlError) return 'form';
  if (landing === 'pending') return 'pending';
  if (landing === 'failed') return 'landing-failed';
  if (landing === 'email-code') return 'form';
  // A finished landing only finishes: neither the target nor the query can stop it here.
  const landed = landing === 'signed-in';
  if (!landed && target === 'invalid') return 'start-from-app';
  if (!landed && promptLogin) return 'form';
  if (session === 'loading') return landed ? 'pending' : 'loading';
  if (session === 'error') return 'session-error';
  if (session === 'signed-out') return 'form';
  return !landed && hasInviteToken ? 'invitation' : 'finish';
};

/** The search a step that was left keeps for the sign-in form, "?"-prefixed: a fresh one, with prompt=login. */
export const leaveSearch = (search: string): string => withPromptLogin(freshSignInSearch(search));

/**
 * What the way out of an account recovery or a password reset keeps for the sign-in form. Nobody is logged in by them, so
 * with an open request it asks for the form: the live session of another person must not finish that request.
 */
export const loggedOutSearch = (search: string): string => {
  const kept = freshSignInSearch(search);
  return readParentChallengeIdFromURL() ? withPromptLogin(kept) : kept;
};

/** The search with prompt=login, "?"-prefixed. Everything else stays, error and message too. */
export const withPromptLogin = (search: string): string => {
  const params = new URLSearchParams(search);
  params.set('prompt', 'login');
  return `?${params}`;
};
