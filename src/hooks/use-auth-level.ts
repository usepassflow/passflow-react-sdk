import { type Passflow, PassflowEvent, type PassflowSubscriber } from '@passflow/core';
import { useEffect, useState } from 'react';
import { type AuthLevel, authLevelFromAcr } from '@/components/ui/auth-level-badge/auth-level';
import { useHydrated } from './use-hydrated';
import { usePassflow } from './use-passflow';

const LEVEL_EVENTS = [
  PassflowEvent.SignIn,
  PassflowEvent.Register,
  PassflowEvent.Refresh,
  PassflowEvent.SignOut,
  PassflowEvent.SessionExpired,
  PassflowEvent.HostedSessionChanged,
];

const NONE = authLevelFromAcr(undefined);

/** The sign-in strength of the stored session. None when no one is signed in or the token says nothing usable. */
export const readAuthLevel = (passflow: Pick<Passflow, 'isAuthenticated' | 'getParsedTokens' | 'hostedSession'>): AuthLevel => {
  const hosted = passflow.hostedSession?.state;
  if (hosted?.status === 'signed-in') return authLevelFromAcr(hosted.session.acr);
  // The parsed token carries the whole payload; the claim is read even though the token type does not declare it.
  const token = passflow.isAuthenticated() ? passflow.getParsedTokens()?.access_token : undefined;
  return authLevelFromAcr((token as { acr?: unknown } | undefined)?.acr);
};

/** The current session's sign-in strength. Re-renders on sign-in, sign-up, refresh (including step-up), sign-out and session expiry. */
export const useAuthLevel = (): AuthLevel => {
  const passflow = usePassflow();
  const hydrated = useHydrated();
  const [level, setLevel] = useState<AuthLevel>(() => readAuthLevel(passflow));

  useEffect(() => {
    const update = () => {
      const next = readAuthLevel(passflow);
      setLevel((current) => (current.value === next.value ? current : next));
    };
    // The session may have changed between the first render and this subscription.
    update();
    const subscriber: PassflowSubscriber = { onAuthChange: update };
    passflow.subscribe(subscriber, LEVEL_EVENTS);
    return () => passflow.unsubscribe(subscriber, LEVEL_EVENTS);
  }, [passflow]);

  return hydrated ? level : NONE;
};
