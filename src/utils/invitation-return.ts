import type { HostedSessionInfo, HostedSessionState } from '@passflow/core';
import { type IssuedAddress, invitationEnd } from './hosted-target';

type SessionMark = Pick<HostedSessionInfo, 'sub' | 'authTime'>;

/**
 * `plain`: this page is the start's own landing address with nothing added, as the server opens it for an app with PKCE
 * off. `before` is the session that was live at the start.
 */
export type InvitationReturn = IssuedAddress & { plain: boolean; before?: SessionMark };

const key = 'passflow_invitation_return';
const maxAge = 10 * 60_000;

/** Forgets the kept address. Storage that throws is ignored here and below: the sign-in then ends without the address. */
export const clearInvitationReturn = (): void => {
  try {
    sessionStorage.removeItem(key);
  } catch {}
};

/**
 * Keeps where the invitation's sign-in ends while a redirect start leaves the page: the address and the tenant, never the
 * token. A start with no such address forgets the one before. `landing` is the start's `redirect_url`; it is left out
 * when the session of the moment is not known, because a new one could not be told from it.
 */
export const storeInvitationReturn = (
  inviteToken: string | undefined,
  landing?: string,
  session?: HostedSessionState,
): void => {
  clearInvitationReturn();
  const end = invitationEnd(inviteToken);
  if (!end.address) return;
  try {
    const before =
      session?.status === 'signed-in' ? { sub: session.session.sub, authTime: session.session.authTime } : undefined;
    const isKnown = before || session?.status === 'signed-out';
    sessionStorage.setItem(
      key,
      JSON.stringify({ ...end, before, landing: isKnown ? landing : undefined, storedAt: Date.now() }),
    );
  } catch {}
};

/** Compares decoded values: the server encodes them again. */
const isPlainReturn = (landing: string | undefined): boolean => {
  if (!landing) return false;
  const sent = new URL(landing).searchParams;
  const here = new URLSearchParams(window.location.search);
  if (here.has('error') || here.has('invite_token')) return false;
  return ['appid', 'redirectto'].every((name) => here.get(name) === sent.get(name));
};

/** Reads the kept address. Undefined when there is none, or it is older than 10 minutes. */
export const readInvitationReturn = (): InvitationReturn | undefined => {
  try {
    const value = sessionStorage.getItem(key);
    if (!value) return undefined;
    const { address, tenantId, before, landing, storedAt } = JSON.parse(value);
    return Date.now() - storedAt <= maxAge ? { address, tenantId, before, plain: isPlainReturn(landing) } : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The kept end for a plain return, once the page's session is another one than before the start. Only that speaks for the
 * sign-in, so the end is marked as inferred. With SSO, the same person coming back through the same session of their
 * identity provider can have the same `sub` and `authTime`: they have joined and see "You're signed in", not the
 * invitation's address.
 */
export const plainReturnEnd = (
  kept: InvitationReturn | undefined,
  now: HostedSessionState | undefined,
): IssuedAddress | undefined => {
  if (!kept?.plain || now?.status !== 'signed-in') return undefined;
  const isSame = now.session.sub === kept.before?.sub && now.session.authTime === kept.before.authTime;
  return isSame ? undefined : { ...kept, isInferred: true };
};
