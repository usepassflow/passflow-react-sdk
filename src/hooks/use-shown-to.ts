import { PassflowEvent, type PassflowSubscriber } from '@passflow/core';
import { type RefObject, useEffect, useRef } from 'react';
import { usePassflow } from './use-passflow';

/**
 * With a hosted session: the person this screen was first shown to, for `checkPerson`. Filled from the session's own
 * event, so a screen mounted while the session loads learns its person without a render.
 */
export const useShownTo = (): RefObject<string | undefined> => {
  const passflow = usePassflow();
  const shownTo = useRef<string | undefined>(undefined);
  useEffect(() => {
    const session = passflow.hostedSession;
    if (!session) return;
    const learn = () => {
      if (session.state.status === 'signed-in') shownTo.current ??= session.state.session.sub;
    };
    learn();
    const subscriber: PassflowSubscriber = { onAuthChange: learn };
    const events = [PassflowEvent.HostedSessionChanged];
    passflow.subscribe(subscriber, events);
    return () => passflow.unsubscribe(subscriber, events);
  }, [passflow]);
  return shownTo;
};
