import type { Passflow, PassflowSubscriber, UserMembership } from '@passflow/core';
import { useEffect, useState } from 'react';
import { useHydrated } from './use-hydrated';
import { usePassflow } from './use-passflow';
import { SESSION_EVENTS } from './use-user';

// Core emits no event for a join, so useJoinInvite announces it here. Keyed by instance: a join under one
// PassflowProvider re-reads only that provider's hooks. A WeakMap, so a replaced instance is not kept alive.
const joinListeners = new WeakMap<Passflow, Set<() => void>>();

/** Every mounted useMembership of `passflow` reads the membership again. Internal: not exported from the package. */
export const membershipChanged = (passflow: Passflow): void => {
  for (const listener of [...(joinListeners.get(passflow) ?? [])]) listener();
};

// Core's getMembership reads the token cache without checking that the session is still signed in.
const readMembership = (passflow: Passflow) => (passflow.isAuthenticated() ? passflow.getMembership() : undefined);

const sameMembership = (a?: UserMembership, b?: UserMembership) => JSON.stringify(a?.raw) === JSON.stringify(b?.raw);

type Snapshot = { passflow: Passflow; membership: UserMembership | undefined };

/**
 * The signed-in user's tenant membership, from core's getMembership(): the ID token's `tenants` claim, else the
 * access token's. `undefined` when signed out, before hydration, or when neither token carries membership (the
 * scopes leave it out, or the user is in no tenant). Re-reads on sign-in, sign-up, refresh, a restored
 * session, sign-out, session expiry, access-token expiry, and after useJoinInvite's join resolves. Display data: the
 * server authorizes every tenant call.
 */
export const useMembership = (): UserMembership | undefined => {
  const passflow = usePassflow();
  const hydrated = useHydrated();
  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({ passflow, membership: readMembership(passflow) }));

  useEffect(() => {
    const update = () => {
      const membership = readMembership(passflow);
      setSnapshot((current) =>
        current.passflow === passflow && sameMembership(current.membership, membership) ? current : { passflow, membership },
      );
    };
    // The session may have changed between the first render and this subscription.
    update();
    const subscriber: PassflowSubscriber = { onAuthChange: update };
    passflow.subscribe(subscriber, SESSION_EVENTS);
    const listeners = joinListeners.get(passflow) ?? new Set<() => void>();
    joinListeners.set(passflow, listeners);
    listeners.add(update);
    return () => {
      passflow.unsubscribe(subscriber, SESSION_EVENTS);
      listeners.delete(update);
    };
  }, [passflow]);

  if (!hydrated) return undefined;
  // The provider replaced its instance (new scopes from settings, a new appId) and the effect has not run yet: the
  // snapshot is the old instance's, so read the current one. Never the old value, and no blank commit.
  return snapshot.passflow === passflow ? snapshot.membership : readMembership(passflow);
};
