import { type Passflow, PassflowEvent, type PassflowSubscriber, TokenDeliveryMode } from '@passflow/core';
import { useEffect, useState } from 'react';
import { type AuthLevel, authLevelFromAcr } from '@/components/ui/auth-level-badge/auth-level';
import { useHydrated } from './use-hydrated';
import { usePassflow } from './use-passflow';

const LEVEL_EVENTS = [
  PassflowEvent.SignIn,
  PassflowEvent.Register,
  PassflowEvent.Refresh,
  PassflowEvent.SessionRestored,
  PassflowEvent.SignOut,
  PassflowEvent.SessionExpired,
  PassflowEvent.HostedSessionChanged,
];

const NONE = authLevelFromAcr(undefined);

/** The sign-in strength of the stored session. None when no one is signed in or the token says nothing usable. */
export const readAuthLevel = (
  passflow: Pick<Passflow, 'isAuthenticated' | 'getParsedTokens' | 'hostedSession'> &
    Partial<Pick<Passflow, 'getDeliveryMode'>>,
): AuthLevel => {
  const hosted = passflow.hostedSession?.state;
  if (hosted?.status === 'signed-in') return authLevelFromAcr(hosted.session.acr);
  // The parsed token carries the whole payload; the claim is read even though the token type does not declare it.
  const tokens = passflow.isAuthenticated() ? passflow.getParsedTokens() : undefined;
  // A cookie app has no access token in the page.
  const token = passflow.getDeliveryMode?.() === TokenDeliveryMode.Cookie ? tokens?.id_token : tokens?.access_token;
  return authLevelFromAcr((token as { acr?: unknown } | undefined)?.acr);
};

type Snapshot = { passflow: Passflow; level: AuthLevel };

/** The current session's sign-in strength. Re-renders on sign-in, sign-up, refresh (including step-up), sign-out and session expiry. */
export const useAuthLevel = (): AuthLevel => {
  const passflow = usePassflow();
  const hydrated = useHydrated();
  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({ passflow, level: readAuthLevel(passflow) }));

  useEffect(() => {
    const update = () => {
      const level = readAuthLevel(passflow);
      setSnapshot((current) =>
        current.passflow === passflow && current.level.value === level.value ? current : { passflow, level },
      );
    };
    // The session may have changed between the first render and this subscription.
    update();
    const subscriber: PassflowSubscriber = { onAuthChange: update };
    passflow.subscribe(subscriber, LEVEL_EVENTS);
    return () => passflow.unsubscribe(subscriber, LEVEL_EVENTS);
  }, [passflow]);

  if (!hydrated) return NONE;
  // With a hosted session a replaced instance's level is not shown until the effect runs: the current one is read.
  return passflow.hostedSession && snapshot.passflow !== passflow ? readAuthLevel(passflow) : snapshot.level;
};
