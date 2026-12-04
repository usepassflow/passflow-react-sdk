/**
 * Every sign-in strength the server issues, weakest first. Each entry's `value` is its index.
 * This table is the only place the names live; a stronger level is one more row at the end,
 * and the types, the mapping and the badge's bar count follow from it.
 */
const AUTH_LEVELS = [
  { value: 0, name: 'None' },
  { value: 1, name: 'Single-factor' },
  { value: 2, name: 'Multi-factor' },
  { value: 3, name: 'Hardware-bound' },
] as const satisfies readonly { readonly value: number; readonly name: string }[];

export type AuthLevel = (typeof AUTH_LEVELS)[number];

export type AuthLevelValue = AuthLevel['value'];

export type AuthLevelName = AuthLevel['name'];

const NONE: AuthLevel = AUTH_LEVELS[0];

const levelAt = (value: number): AuthLevel => AUTH_LEVELS[value] ?? NONE;

const STRONGEST = levelAt(AUTH_LEVELS.length - 1);

/** The highest level's value, which is also how many bars the badge draws. */
export const AUTH_LEVEL_MAX: AuthLevelValue = STRONGEST.value;

const CANONICAL_NON_NEGATIVE_INTEGER = /^(0|[1-9]\d*)$/;

/**
 * The sign-in strength a token claim stands for. A canonical non-negative integer string counts,
 * and one above the strongest known level reads as the strongest. Anything else, including a
 * missing claim, numbers, "", " 2", "02", "-1", "1.5" and "abc", is None, so the badge never
 * shows more strength than the session has.
 */
export const authLevelFromAcr = (acr: unknown): AuthLevel => {
  if (typeof acr !== 'string' || !CANONICAL_NON_NEGATIVE_INTEGER.test(acr)) return NONE;
  return levelAt(Math.min(Number(acr), STRONGEST.value));
};
