import { type Passflow, PassflowEvent, type PassflowSubscriber } from '@passflow/core';
import { useEffect, useState } from 'react';
import { useHydrated } from './use-hydrated';
import { usePassflow } from './use-passflow';

/**
 * The signed-in user, from the tokens. Every field is absent when no one is signed in. `email` and `phone` come from
 * the ID token, so they need `openid` and the scopes that carry `email` / `phone_number`; the access token carries no
 * profile data. With the provider's `hostedSession` there are no tokens and only `id` is known.
 */
export type PassflowUser = {
  /** The user id, the tokens' `sub` (the ID token's, else the access token's). */
  id?: string;
  email?: string;
  phone?: string;
};

/** The core events after which the session may have changed. Shared with useMembership. Internal: not exported from the package. */
export const SESSION_EVENTS = [
  PassflowEvent.SignIn,
  PassflowEvent.Register,
  PassflowEvent.Refresh,
  PassflowEvent.SessionRestored,
  PassflowEvent.SignOut,
  PassflowEvent.SessionExpired,
  PassflowEvent.TokenCacheExpired,
  PassflowEvent.HostedSessionChanged,
];

const signedOut: PassflowUser = {};

const readUser = (passflow: Passflow): PassflowUser => {
  const hosted = passflow.hostedSession?.state;
  if (hosted?.status === 'signed-in') return { id: hosted.session.sub };
  const tokens = passflow.isAuthenticated() ? passflow.getParsedTokens() : undefined;
  if (!tokens) return signedOut;
  return {
    id: tokens.id_token?.sub || tokens.access_token?.sub || undefined,
    email: tokens.id_token?.email || undefined,
    phone: tokens.id_token?.phone_number || undefined,
  };
};

const sameUser = (a: PassflowUser, b: PassflowUser) => a.id === b.id && a.email === b.email && a.phone === b.phone;

type Snapshot = { passflow: Passflow; user: PassflowUser };

/**
 * The signed-in user's id, email and phone. Re-renders on sign-in, sign-up, refresh, a restored session, sign-out,
 * session expiry, and when the access token expires with no refresh token.
 */
export const useUser = (): PassflowUser => {
  const passflow = usePassflow();
  const hydrated = useHydrated();
  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({ passflow, user: readUser(passflow) }));

  useEffect(() => {
    const update = () => {
      const user = readUser(passflow);
      setSnapshot((current) => (current.passflow === passflow && sameUser(current.user, user) ? current : { passflow, user }));
    };
    // The session may have changed between the first render and this subscription.
    update();
    const subscriber: PassflowSubscriber = { onAuthChange: update };
    passflow.subscribe(subscriber, SESSION_EVENTS);
    return () => passflow.unsubscribe(subscriber, SESSION_EVENTS);
  }, [passflow]);

  if (!hydrated) return signedOut;
  // The provider replaced its instance (new scopes from settings, a new appId) and the effect has not run yet: the
  // snapshot is the old instance's, so read the current one. Never the old value, and no blank commit.
  return snapshot.passflow === passflow ? snapshot.user : readUser(passflow);
};
