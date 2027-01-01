import { unescapeAmpersands } from './url-params';

/** The administrator's recovery link: its one-time token and, when the link names it, the account. */
export type RecoveryLink = { token: string; userId?: string };

const tokenParam = 'recovery_token';
const userParam = 'user_id';

const linkIn = (params: string): RecoveryLink | undefined => {
  const values = new URLSearchParams(unescapeAmpersands(params));
  const token = values.get(tokenParam);
  if (!token) return undefined;
  const userId = values.get(userParam);
  return userId ? { token, userId } : { token };
};

/** Reads the link from the query first, else from the fragment: a plain one, or the query of a hash route, also with no slash. */
export const readRecoveryLink = (search: string, hash: string): RecoveryLink | undefined =>
  linkIn(search) ?? linkIn(hash.replace(/^#(\/[^?]*\??|[^?=&]+\?)?/, ''));

/** The query without the link. Works on the raw text, so every other param keeps its exact encoding. */
export const withoutRecoveryLink = (search: string): string => {
  const pairs = unescapeAmpersands(search).replace(/^\?/, '').split('&');
  const nameOf = (pair: string) => Array.from(new URLSearchParams(pair).keys())[0];
  if (!pairs.some((pair) => nameOf(pair) === tokenParam)) return search;
  const kept = pairs.filter((pair) => ![tokenParam, userParam].includes(nameOf(pair) ?? '')).join('&');
  return kept && `?${kept}`;
};

/** The page without the link, in its query and in its fragment. A hash route stays. */
export const pageWithoutRecoveryLink = (page: string): string => {
  const [, path = '', search = '', route = '', rest = ''] =
    /^([^?#]*)(\?[^#]*)?(#\/[^?]*|#[^?=&]+(?=\?))?(.*)$/s.exec(page) ?? [];
  const fragment = route ? route + withoutRecoveryLink(rest) : linkIn(rest.slice(1)) ? '' : rest;
  return path + withoutRecoveryLink(search) + fragment;
};

/** The link as a fragment, for a move to another page: a fragment reaches no server. */
export const recoveryFragment = (link: RecoveryLink | undefined): string => {
  if (!link) return '';
  const params = new URLSearchParams({ [tokenParam]: link.token, ...(link.userId && { [userParam]: link.userId }) });
  return `#${params}`;
};
