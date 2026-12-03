import {
  type ErrorPayload,
  type PassflowEnterpriseConnection,
  PassflowEvent,
  type PassflowFederatedAuthPayload,
  type PassflowSubscriber,
} from '@passflow/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { enterpriseErrorMessage } from '@/utils/auth-error';
import { usePassflow } from './use-passflow';

type FederatedProvider = PassflowFederatedAuthPayload['provider'];

/**
 * Where the SSO sign-in is. `busy` on the email step is the lookup, or the start that follows a single match; on the
 * picker it is the start of the chosen connection.
 */
export type EnterpriseSsoStep =
  | { kind: 'idle' }
  | { kind: 'email'; busy: boolean; error: string | null }
  | { kind: 'picker'; connections: PassflowEnterpriseConnection[]; busy: boolean; error: string | null }
  | { kind: 'unavailable' };

export type UseEnterpriseSso = {
  step: EnterpriseSsoStep;
  /** Opens the email step from the sign-in form. */
  open: () => void;
  /** One step back: the email step returns to the form, the picker and the not-available message to the email step. Ignored while busy. */
  back: () => void;
  /** Leaves SSO for the sign-in form from any step. Ignored while busy. */
  close: () => void;
  /** Looks up the connections for the email: one starts at once, several open the picker, none is `unavailable`. */
  submitEmail: (email: string) => Promise<void>;
  /** Starts the picked connection. */
  choose: (connectionId: string) => void;
};

const ERROR_EVENTS = [PassflowEvent.Error];

/** The caller's federated start: `loginHint` is the email the connections were looked up for. */
export type EnterpriseSsoStart = (provider: FederatedProvider, loginHint: string) => void;

/**
 * The SSO sign-in steps: asks `passflow.enterpriseResolve` which connections serve an email and starts one through
 * `start`, the caller's federated start, as provider `conn_<connection id>` with that email as the login hint, which
 * an OIDC identity provider uses to skip asking for the account again.
 *
 * A started sign-in navigates away, so the step stays busy. A start that core could not make is reported only as an
 * `Error` event with operation `federated.redirect`; it ends the busy state and shows the message in the step.
 */
export const useEnterpriseSso = (start: EnterpriseSsoStart): UseEnterpriseSso => {
  const passflow = usePassflow();
  const [step, setStep] = useState<EnterpriseSsoStep>({ kind: 'idle' });

  // The step as the callbacks see it: written with the state, so two calls in one tick read the first one's result.
  const stepRef = useRef<EnterpriseSsoStep>(step);
  const startingRef = useRef(false);
  // The email the current connections were looked up for.
  const emailRef = useRef('');
  const startRef = useRef(start);
  startRef.current = start;

  const move = useCallback((next: EnterpriseSsoStep) => {
    stepRef.current = next;
    setStep(next);
  }, []);

  const failStart = useCallback(
    (error: unknown) => {
      startingRef.current = false;
      const current = stepRef.current;
      if (current.kind !== 'email' && current.kind !== 'picker') return;
      move({ ...current, busy: false, error: enterpriseErrorMessage(error) });
    },
    [move],
  );

  // Subscribed for the hook's whole life and gated by the ref: core can report a failed start before an effect that
  // followed the busy state would have run.
  useEffect(() => {
    const subscriber: PassflowSubscriber = {
      onAuthChange: (eventType, payload) => {
        if (eventType !== PassflowEvent.Error || !startingRef.current) return;
        const failure = payload as ErrorPayload | undefined;
        if (failure?.operation !== 'federated.redirect') return;
        failStart(failure.originalError);
      },
    };
    passflow.subscribe(subscriber, ERROR_EVENTS);
    return () => passflow.unsubscribe(subscriber, ERROR_EVENTS);
  }, [passflow, failStart]);

  // Browser Back from the identity provider can restore this page as it was left, still busy. The start is over by
  // then, so the step takes input again.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted || !startingRef.current) return;
      startingRef.current = false;
      const current = stepRef.current;
      if (current.kind === 'email' || current.kind === 'picker') move({ ...current, busy: false });
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [move]);

  const startConnection = useCallback(
    (connectionId: string) => {
      startingRef.current = true;
      try {
        startRef.current(`conn_${connectionId}`, emailRef.current);
      } catch (error) {
        failStart(error);
      }
    },
    [failStart],
  );

  const open = useCallback(() => {
    if (stepRef.current.kind === 'idle') move({ kind: 'email', busy: false, error: null });
  }, [move]);

  const back = useCallback(() => {
    const current = stepRef.current;
    if (current.kind === 'email' && !current.busy) move({ kind: 'idle' });
    else if (current.kind === 'unavailable' || (current.kind === 'picker' && !current.busy)) {
      move({ kind: 'email', busy: false, error: null });
    }
  }, [move]);

  const close = useCallback(() => {
    const current = stepRef.current;
    if ((current.kind === 'email' || current.kind === 'picker') && current.busy) return;
    move({ kind: 'idle' });
  }, [move]);

  const submitEmail = useCallback(
    async (email: string): Promise<void> => {
      const current = stepRef.current;
      if (current.kind !== 'email' || current.busy) return;
      move({ kind: 'email', busy: true, error: null });
      emailRef.current = email;

      try {
        const { available, connections } = await passflow.enterpriseResolve(email);
        const first = available ? connections[0] : undefined;
        if (first === undefined) move({ kind: 'unavailable' });
        else if (connections.length === 1) startConnection(first.connection_id);
        else move({ kind: 'picker', connections, busy: false, error: null });
      } catch (error) {
        move({ kind: 'email', busy: false, error: enterpriseErrorMessage(error) });
      }
    },
    [passflow, move, startConnection],
  );

  const choose = useCallback(
    (connectionId: string) => {
      const current = stepRef.current;
      if (current.kind !== 'picker' || current.busy) return;
      move({ ...current, busy: true, error: null });
      startConnection(connectionId);
    },
    [move, startConnection],
  );

  return { step, open, back, close, submitEmail, choose };
};
