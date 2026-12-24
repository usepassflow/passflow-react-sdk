import { type Passflow, TokenDeliveryMode } from '@passflow/core';

/**
 * Cookie apps only: whether this tab has no session, for example because another user signed in in another tab. The
 * browser's cookies can then be that user's. Core checks this for its own calls: ask right before a request that sends
 * the cookies without core.
 */
export const hasCookieSessionEnded = (
  passflow: Pick<Passflow, 'hostedSession' | 'getDeliveryMode' | 'isAuthenticated'>,
): boolean => !passflow.hostedSession && passflow.getDeliveryMode() === TokenDeliveryMode.Cookie && !passflow.isAuthenticated();
