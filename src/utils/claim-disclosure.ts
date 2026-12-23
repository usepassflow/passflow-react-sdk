import { isText } from './is-text';

/** Pure functions that say where the consent and device pages list each claim, and which claims a grant releases. */

/** One place a claim is listed. */
export type ClaimDisclosure = {
  /** The server's id for the claim. The page compares it and uses it as a list key. */
  entry: string;
  /** The claim name as the token carries it. */
  name: string;
  /**
   * The three kinds the server sends today, plus any future kind kept as sent. Only `'scope'` places a claim
   * under a scope row. Code must not switch exhaustively over this field: a new kind can arrive at any time.
   */
  kind: 'scope' | 'access_list' | 'custom' | (string & {});
  /** Present when kind is `'scope'`: the scope that releases it. */
  scope?: string;
  /** Present for a resource's access list: equals `resources[].uri`. */
  resource?: string;
  /** Plain text from the hook or module; shown in place of the name for `'custom'`. */
  description?: string;
};

/** A claim as the screen lists it. */
export type ClaimLine = { entry: string; label: string };

/**
 * The claims the page can use. Non-array → []. An item is kept when entry and name are non-empty strings;
 * kind is kept as sent (a non-string kind reads as an unknown kind); scope, resource and description are
 * kept only when non-empty strings.
 */
export const readClaims = (list: unknown): ClaimDisclosure[] => {
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: unknown): ClaimDisclosure[] => {
    if (typeof item !== 'object' || item === null) return [];
    const { entry, name, kind, scope, resource, description } = item as Record<string, unknown>;
    if (!isText(entry) || !isText(name)) return [];
    return [
      {
        entry,
        name,
        kind: typeof kind === 'string' ? kind : '',
        ...(isText(scope) ? { scope } : {}),
        ...(isText(resource) ? { resource } : {}),
        ...(isText(description) ? { description } : {}),
      },
    ];
  });
};

/** A claim that comes with a scope is in the token only while that scope is on. Every other claim always is. */
const isReleased = (claim: ClaimDisclosure, onScopes: readonly string[]): boolean =>
  claim.kind !== 'scope' || !claim.scope || onScopes.includes(claim.scope);

/** Which tenants an access list's `tenants` claim holds: the `tenant:<id>` scopes on, or all when none narrows it. */
const tenantsLabel = (onScopes: readonly string[]): string => {
  const ids = onScopes.flatMap((scope) => /^tenant:(.+)$/.exec(scope)?.[1] ?? []);
  return ids.length === 0 || ids.includes('all') ? 'All your tenants' : `Only these tenants: ${ids.join(', ')}`;
};

/** An access list's `tenants` is worded by the scopes on, a described `'custom'` claim by its description, others by name. */
const labelOf = (sameEntry: readonly ClaimDisclosure[], name: string, onScopes: readonly string[]): string =>
  sameEntry.some((claim) => claim.kind === 'access_list' && claim.name === 'tenants')
    ? tenantsLabel(onScopes)
    : (sameEntry.find((claim) => claim.kind === 'custom' && claim.description)?.description ?? name);

/** One line per entry, in server order. */
const toLines = (claims: readonly ClaimDisclosure[], onScopes: readonly string[]): ClaimLine[] | undefined => {
  const lines = claims
    .filter((claim, index) => claims.findIndex(({ entry }) => entry === claim.entry) === index)
    .map(({ entry, name }) => ({
      entry,
      label: labelOf(
        claims.filter((claim) => claim.entry === entry),
        name,
        onScopes,
      ),
    }));
  return lines.length > 0 ? lines : undefined;
};

/** The claims listed under one scope's row, on or off (the UI hides them while it is off). Undefined when none. */
export const claimsUnderScope = (claims: readonly ClaimDisclosure[], scope: string): ClaimLine[] | undefined =>
  toLines(
    claims.filter((claim) => claim.kind === 'scope' && claim.scope === scope),
    [],
  );

/** "This app will receive": the released claims that no drawn row lists. `onScopes` is in requested order. Undefined when none. */
export const claimsReceived = (
  claims: readonly ClaimDisclosure[],
  rowScopes: readonly string[],
  onScopes: readonly string[],
): ClaimLine[] | undefined =>
  toLines(
    claims.filter(
      (claim) => isReleased(claim, onScopes) && !(claim.kind === 'scope' && claim.scope && rowScopes.includes(claim.scope)),
    ),
    onScopes,
  );

/** The entries of the claims the token carries with these scopes on. A membership list: it may repeat an entry. */
export const releasedEntries = (claims: readonly ClaimDisclosure[], onScopes: readonly string[]): string[] =>
  claims.filter((claim) => isReleased(claim, onScopes)).map(({ entry }) => entry);
