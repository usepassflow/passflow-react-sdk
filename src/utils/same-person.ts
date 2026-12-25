import type { HostedSession, HostedSessionInfo } from '@passflow/core';

export const personChangedMessage = 'Your sign-in changed or could not be checked. Reopen this page.';

/** Reads the session again and compares it with the person the screen was shown to. */
export const checkPerson = async (
  session: HostedSession,
  shownTo: string | undefined,
): Promise<'same' | 'changed' | 'signed-out'> => {
  const state = await session.refresh();
  if (state.status === 'signed-out') return 'signed-out';
  return state.status === 'signed-in' && state.session.sub === shownTo ? 'same' : 'changed';
};

/** The account's masked address, when the server sends one. Delete once core's `HostedSessionInfo` has `accountHint`. */
export const accountHintOf = (session: HostedSessionInfo & { accountHint?: string }): string | undefined =>
  session.accountHint || undefined;
