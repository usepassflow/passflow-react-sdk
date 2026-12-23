import type { TargetVerdict } from './hosted-target';
import { signInSearch } from './second-factor';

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

/**
 * The search a step that was left keeps for the sign-in form, "?"-prefixed: with prompt=login, and without the attempt's
 * own identifier, error and reason. An identifier left there would stand in for the one typed next.
 */
export const leaveSearch = (search: string): string => {
  const kept = new URLSearchParams(signInSearch(search));
  for (const name of ['error', 'message', 'reason', 'email', 'phone', 'username']) kept.delete(name);
  return withPromptLogin(kept.toString());
};

/** The search with prompt=login, "?"-prefixed. Everything else stays, error and message too. */
export const withPromptLogin = (search: string): string => {
  const params = new URLSearchParams(search);
  params.set('prompt', 'login');
  return `?${params}`;
};
