/**
 * Utility for native handling of URL parameters
 */
import { useSearchSource } from '../context/search-context';

/**
 * Some mail clients deliver a link with its `&` separators HTML-escaped as `&amp;`. Only that escape is undone: any
 * wider entity decoding would read a key such as `&notice=` as the `&not` entity.
 */
export const unescapeAmpersands = (search: string): string => search.replaceAll('&amp;', '&');

const withQuestionMark = (params: URLSearchParams) => (params.toString() ? `?${params.toString()}` : '');

/**
 * Read `parent_challenge_id` from the current URL's query string.
 * Returns `undefined` when not present so callers can short-circuit
 * the OIDC interceptor on non-OIDC mounts.
 *
 * Lowercases only the parameter KEYS (not values) so the
 * KSUID-shaped value isn't corrupted on the way through. (URL params
 * are case-sensitive per RFC 3986; some Passflow URLs use mixed
 * case like `appId=...`. The lowercase-keys treatment mirrors what
 * the bundled login-app was doing pre-SDK-migration.)
 */
export const readParentChallengeIdFromURL = (): string | undefined =>
  typeof window === 'undefined' ? undefined : parentChallengeIdOf(window.location.search);

/** The same for any query string. */
export const parentChallengeIdOf = (search: string): string | undefined => {
  const raw = new URLSearchParams(search);
  // Lowercase only keys, preserve values (values are often
  // case-sensitive — KSUIDs, JWTs, OIDC state, etc.).
  const lower = new URLSearchParams(Array.from(raw, ([key, value]) => [key.toLowerCase(), value]));
  const value = lower.get('parent_challenge_id');
  return value || undefined;
};

/** The query of the page, and that of a hash route. */
const pageQueries = (): string[] =>
  typeof window === 'undefined' ? [] : [window.location.search, window.location.hash.replace(/^[^?]*/, '')];

/** Whether the page's address asks for the sign-in form with `prompt=login`, in its own query or in that of a hash route. */
export const asksForForm = (): boolean => pageQueries().some((query) => new URLSearchParams(query).get('prompt') === 'login');

/** The `token` of an emailed link in the page's address. */
export const readLinkToken = (): string | undefined =>
  pageQueries()
    .map((query) => new URLSearchParams(query).get('token'))
    .find(Boolean) ?? undefined;

const isParentChallengePair = (pair: string): boolean =>
  Array.from(new URLSearchParams(pair).keys())[0]?.toLowerCase() === 'parent_challenge_id';

/**
 * The URL without `parent_challenge_id`, in any key case. Works on the raw query, so every other param keeps its
 * exact encoding.
 */
export const urlWithoutParentChallenge = (url: string): string => {
  const hashAt = url.indexOf('#');
  const hash = hashAt < 0 ? '' : url.slice(hashAt);
  const beforeHash = hashAt < 0 ? url : url.slice(0, hashAt);
  const queryAt = beforeHash.indexOf('?');
  if (queryAt < 0) return url;

  const kept = beforeHash
    .slice(queryAt + 1)
    .split('&')
    .filter((pair) => !isParentChallengePair(pair));
  return `${beforeHash.slice(0, queryAt)}${kept.length > 0 ? `?${kept.join('&')}` : ''}${hash}`;
};

/** Whether the query is that of an emailed sign-in link: app, challenge and code. Leftovers of an earlier attempt lack the app. */
export const isEmailedLink = (search: string): boolean => {
  const query = new URLSearchParams(unescapeAmpersands(search));
  return Boolean(query.get('app_id') && query.get('challenge_id') && query.get('otp'));
};

/** Whether the page was opened with such a link, also at a hash route. */
export const isEmailedLinkPage = (): boolean => pageQueries().some(isEmailedLink);

/**
 * Get URL parameters. Inside PassflowFlow they come from the flow's location; outside it, from the
 * address bar.
 * @param defaultValues Default values
 * @returns Object with methods getAll, get, set
 */
export const useUrlParams = <T extends Record<string, string>>(defaultValues?: T) => {
  const source = useSearchSource();
  const searchParams = new URLSearchParams(unescapeAmpersands(source.read()));

  // Set default values if parameters don't exist
  if (defaultValues) {
    let hasChanged = false;

    for (const [key, value] of Object.entries(defaultValues)) {
      if (!searchParams.has(key) && value !== '') {
        searchParams.set(key, value);
        hasChanged = true;
      }
    }

    if (hasChanged) {
      source.write(withQuestionMark(searchParams), { replace: true });
    }
  }

  /**
   * Get all parameters
   */
  const getAll = () => {
    const params: Record<string, string> = {};

    for (const [key, value] of searchParams.entries()) {
      params[key] = value;
    }

    return params;
  };

  /**
   * Get parameter value
   * @param key Parameter key
   */
  const get = (key: string) => {
    const value = searchParams.get(key);
    return value === '' ? null : value;
  };

  /**
   * Set parameters
   * @param params Object with parameters
   * @param options `replace` writes over the current history entry instead of adding one
   */
  const set = (params: Record<string, string>, { replace = false }: { replace?: boolean } = {}) => {
    const newSearchParams = new URLSearchParams(source.read());

    for (const [key, value] of Object.entries(params)) {
      if (value === null || value === undefined || value === '') {
        newSearchParams.delete(key);
      } else {
        newSearchParams.set(key, value);
      }
    }

    source.write(withQuestionMark(newSearchParams), { replace });
  };

  return {
    getAll,
    get,
    set,
  };
};
