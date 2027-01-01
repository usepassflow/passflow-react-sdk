import { type InvitationToken, parseToken } from '@passflow/core';
import { isUnderPrefix } from './is-under-prefix';
import { undefinedOnCatch } from './undefined-on-catch';

export type TargetVerdict = { kind: 'none' } | { kind: 'valid'; url: string } | { kind: 'invalid' };

/** The hosted flow's place: the page's address, where the flow is mounted ('' at the root) and its sign-in path. */
export type HostedPlace = { href: string; mount: string; signInPath: string };

const parseUrl = (address: string, base: string): URL | undefined => undefinedOnCatch(() => new URL(address, base))(undefined);

/**
 * Judges where a sign-in without a parent wants to end: only a clean path of this origin, at the mount or below it. Open
 * the returned `url` as it is. Its path alone can name another origin (`//evil.example`).
 */
export const judgeTarget = (target: string | null | undefined, { href, mount, signInPath }: HostedPlace): TargetVerdict => {
  if (!target?.trim()) return { kind: 'none' };
  const url = parseUrl(target, href);
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.origin !== new URL(href).origin ||
    url.username ||
    url.password
  )
    return { kind: 'invalid' };

  const path = url.pathname.replace(/\/$/, '');
  url.pathname = path;
  if (/\/\/|%|\/$/.test(path)) return { kind: 'invalid' };
  if (path === mount || path === signInPath) return { kind: 'none' };
  return isUnderPrefix(path, mount) ? { kind: 'valid', url: url.href } : { kind: 'invalid' };
};

const LANDING_NAMES = ['appid', 'app_id', 'redirectto', 'prompt'];

/**
 * Google's landing: the sign-in page with the app and the target, or with its own address when there is no valid target.
 * The server refuses a target that carries a fragment or one of the landing's own names.
 */
export const hostedLandingUrl = (appId: string, target: TargetVerdict, { href, signInPath }: HostedPlace): string => {
  const signInPage = `${new URL(href).origin}${signInPath}`;
  const url = new URL(target.kind === 'valid' ? target.url : signInPage);
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) {
    if (LANDING_NAMES.includes(name.toLowerCase())) url.searchParams.delete(name);
  }
  return `${signInPage}?appid=${encodeURIComponent(appId)}&redirectto=${encodeURIComponent(url.href)}`;
};

/**
 * Where a login on a company's page ends: the server's own address under that page, which opens the app. Built new, so
 * nothing of the page's query or fragment reaches the app.
 */
export const ssoOpenUrl = (appId: string, { href, signInPath }: HostedPlace): string =>
  `${new URL(href).origin}${signInPath}/open?appid=${encodeURIComponent(appId)}`;

/** The payload without a `redirect_url` that resolves to `origin`: the server takes only the app's registered addresses. */
export const withoutOwnRedirect = <T extends { redirect_url?: string }>(payload: T, origin: string): T => {
  if (payload.redirect_url === undefined || parseUrl(payload.redirect_url, origin)?.origin !== origin) return payload;
  const { redirect_url: _, ...rest } = payload;
  return rest as T;
};

/** The `redirect_url` a reset or invitation token names. Undefined for a token that cannot be read. */
export const redirectOf = (token: string | undefined): string | undefined => {
  if (!token) return undefined;
  const claims = undefinedOnCatch(parseToken)(token) as { redirect_url?: string } | undefined;
  return claims?.redirect_url || undefined;
};

/**
 * Where the server said an accepted sign-in ends, and the tenant it joined when an invitation did that. `isInferred`: no
 * answer of the server proves that sign-in.
 */
export type IssuedAddress = { address?: string; tenantId?: string; isInferred?: boolean };

/** The tenant an accepted invitation added the person to: the answer names it, else the invitation's only tenant does. */
export const joinedTenantOf = (inviteToken: string | undefined, answer?: unknown): string | undefined => {
  if (!inviteToken) return undefined;
  const named = (answer as { tenant_id?: string } | undefined)?.tenant_id;
  if (named) return named;
  const claims = undefinedOnCatch(parseToken)(inviteToken) as Partial<InvitationToken> | undefined;
  const tenants = Object.values(claims?.passflow_tm ?? {});
  return tenants.length === 1 ? tenants[0]?.tenant_id : undefined;
};

/** Where a sign-in that accepted this invitation ends. */
export const invitationEnd = (inviteToken: string | undefined, answer?: unknown): IssuedAddress => ({
  address: redirectOf(inviteToken),
  tenantId: joinedTenantOf(inviteToken, answer),
});

/** The same for a page that never held the invitation, such as an emailed link's: its answer names both. */
export const answeredInvitationEnd = (answer: unknown): IssuedAddress | undefined => {
  const { invitation } = answer as { invitation?: { redirect_url?: string; tenant_id?: string } };
  return invitation && { address: invitation.redirect_url || undefined, tenantId: invitation.tenant_id || undefined };
};

const JOINED_TENANT = 'joined_tenant_id';

/** The address with the joined tenant in its query. Text only: a URL parser would rewrite the rest of the query. */
export const withJoinedTenant = (address: string, tenantId: string | undefined): string => {
  if (!tenantId) return address;
  const fragmentAt = address.search(/#|$/);
  const [page, ...rest] = address.slice(0, fragmentAt).split('?');
  const query = rest.join('?');
  const kept = query ? query.split('&').filter((pair) => !new URLSearchParams(pair).has(JOINED_TENANT)) : [];
  const pairs = [...kept, `${JOINED_TENANT}=${encodeURIComponent(tenantId)}`];
  return `${page}?${pairs.join('&')}${address.slice(fragmentAt)}`;
};
