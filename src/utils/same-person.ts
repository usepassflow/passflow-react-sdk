import type { HostedSession, Token } from '@passflow/core';
import { isText } from './is-text';

export const personChangedMessage = 'Your sign-in changed or could not be checked. Reopen this page.';
export const personSwitchedMessage = 'Your sign-in changed. Check the account before you accept.';

/** Reads the session again and compares it with the person the screen was shown to. */
export const checkPerson = async (
  session: HostedSession,
  shownTo: string | undefined,
): Promise<'same' | 'changed' | 'signed-out'> => {
  const state = await session.refresh();
  if (state.status === 'signed-out') return 'signed-out';
  return state.status === 'signed-in' && state.session.sub === shownTo ? 'same' : 'changed';
};

/** The account an ID token names, in the server's order. Core's type leaves out `name`. */
export const accountOfIdToken = (token: (Token & { name?: string }) | undefined): string | undefined =>
  [token?.email, token?.preferred_username, token?.phone_number, token?.name].find(isText);
