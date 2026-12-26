import { isRefusedParentId, type RefusedParentId } from './auth-error';

/**
 * Parent-challenge metadata returned by GET /oidc/requests/{id}.
 * Subset used by the SDK's exchange-on-mount probe.
 */
export type ParentChallengeMeta = {
  request_id: string;
  app_name?: string;
  client_id?: string;
  redirect_uri?: string;
  state?: string;
  response_mode?: string;
  issuer?: string;
  // The OIDC directives the parent carries. `prompt=login` and `max_age` are
  // enforced by the server at /auth/session/exchange, which answers 403 when
  // the hosted session does not satisfy them; `prompt=none` is the SDK's to
  // honour, because only the SDK can decide not to render a form.
  oidc_prompt_login?: boolean;
  oidc_prompt_none?: boolean;
  max_age?: number;
};

export type ParentRequest = {
  /** Undefined when the request could not be read. */
  meta?: ParentChallengeMeta;
  /** Why the request is over. Undefined while it is live, and when the server does not say. */
  refusedId?: RefusedParentId;
};

/** An address with a challenge (an opened link, a waiting or code step) belongs to that challenge, also when its request is over. */
export const isChallengeAddress = (): boolean => new URLSearchParams(window.location.search).has('challenge_id');

/** Reads the sign-in request this page belongs to. Never throws: a request that cannot be read gives nothing. */
export const readParentRequest = async (baseUrl: string, parentChallengeId: string): Promise<ParentRequest> => {
  try {
    const res = await fetch(`${baseUrl}/oidc/requests/${encodeURIComponent(parentChallengeId)}`);
    const body: unknown = await res.json();
    if (typeof body !== 'object' || body === null) return {};
    if (res.ok) return { meta: body as ParentChallengeMeta };
    // Only the id says that the request is over, never the status: a live device request answers 404 too, without an id.
    const { id } = body as { id?: unknown };
    return isRefusedParentId(id) ? { meta: { request_id: parentChallengeId, ...body }, refusedId: id } : {};
  } catch {
    return {};
  }
};
