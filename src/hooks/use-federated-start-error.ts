import { type ErrorPayload, PassflowEvent, type PassflowSubscriber } from '@passflow/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { federatedStartErrorMessage, ssoStartErrorMessage } from '@/utils/auth-error';
import { SSO_REDIRECT_OPERATION } from '@/utils/sso-core';
import { usePassflow } from './use-passflow';

export type UseFederatedStartError = {
  /** The message for the last start that core could not make, or `null`. */
  error: string | null;
  /** Runs the caller's federated or SSO start and watches it until it navigates away or fails. */
  start: (run: () => void) => void;
  /** Drops the message. */
  clear: () => void;
};

const ERROR_EVENTS = [PassflowEvent.Error];

/**
 * The error of a social or SSO sign-in start. A started sign-in navigates away; a start that core could not make (a
 * refused anti-bot check, a sign-in refused by attack protection, a network failure) is reported only as an `Error`
 * event with operation `federated.redirect` or `sso.redirect`. Only such an event after `start` counts, so a failed
 * federated landing reported at mount is not shown here.
 */
export const useFederatedStartError = (): UseFederatedStartError => {
  const passflow = usePassflow();
  const [error, setError] = useState<string | null>(null);
  const startingRef = useRef(false);

  const fail = useCallback((message: string) => {
    startingRef.current = false;
    setError(message);
  }, []);

  // Subscribed for the hook's whole life and gated by the ref: core can report a failed start before an effect that
  // followed the click would have run.
  useEffect(() => {
    const subscriber: PassflowSubscriber = {
      onAuthChange: (eventType, payload) => {
        if (eventType !== PassflowEvent.Error || !startingRef.current) return;
        const failure = payload as ErrorPayload | undefined;
        const operation = failure?.operation;
        if (operation === 'federated.redirect') fail(federatedStartErrorMessage(failure?.originalError));
        else if (operation === SSO_REDIRECT_OPERATION) fail(ssoStartErrorMessage(failure?.originalError));
      },
    };
    passflow.subscribe(subscriber, ERROR_EVENTS);
    return () => passflow.unsubscribe(subscriber, ERROR_EVENTS);
  }, [passflow, fail]);

  // Browser Back from the identity provider can restore this page as it was left. The start is over by then.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) startingRef.current = false;
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const start = useCallback(
    (run: () => void) => {
      startingRef.current = true;
      setError(null);
      try {
        run();
      } catch (failure) {
        fail(federatedStartErrorMessage(failure));
      }
    },
    [fail],
  );

  const clear = useCallback(() => setError(null), []);

  return { error, start, clear };
};
