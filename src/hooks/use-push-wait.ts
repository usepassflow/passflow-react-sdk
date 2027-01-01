import type { TwoFactorChallengeResponse, TwoFactorVerifyResponseV2 } from '@passflow/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { pushChallengeFields, pushStatus, verifyPushChallenge } from '@/push/api-sign-in';
import { usePassflow } from './use-passflow';

const POLL_INTERVAL_MS = 2000;
const TICK_MS = 1000;

export type PushWaitState =
  | { kind: 'waiting'; number: string; secondsLeft: number }
  | { kind: 'verifying'; number: string; secondsLeft: number }
  | { kind: 'refused' }
  | { kind: 'expired' }
  | { kind: 'unavailable' }
  /** `message`: the SDK's text, when no sign-in can go on here. */
  | { kind: 'sign-in-over'; message?: string }
  | { kind: 'rate-limited' }
  /** `message`: why no retry can succeed, when the server refused the invitation or the app refused the person. */
  | { kind: 'failed'; message?: string };

export type UsePushWaitReturn = {
  state: PushWaitState;
  /** From `failed`: tries to finish the sign-in again. Does nothing in any other state. */
  retry: () => void;
};

const initialState = (challenge: TwoFactorChallengeResponse | null): PushWaitState => {
  const fields = challenge ? pushChallengeFields(challenge) : null;
  return fields ? { kind: 'waiting', number: fields.number, secondsLeft: fields.expiresInSeconds } : { kind: 'unavailable' };
};

/**
 * Waits for the user to approve the push request of `challenge` on another browser, then finishes the sign-in and calls
 * `onSignedIn` with the server's answer. It reads the request's status 2 s after each answer, and counts down to its
 * expiry. A new challenge (a resend) starts over. A failed read is simply read again at the next tick.
 */
export const usePushWait = (
  challenge: TwoFactorChallengeResponse | null,
  onSignedIn: (answer: TwoFactorVerifyResponseV2) => void,
): UsePushWaitReturn => {
  const passflow = usePassflow();
  const [state, setState] = useState<PushWaitState>(() => initialState(challenge));
  const onSignedInRef = useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;
  const retryRef = useRef<() => void>(() => undefined);

  // Keyed on the challenge's values, not its identity, so a caller's inline object does not restart the wait.
  const fields = challenge ? pushChallengeFields(challenge) : null;
  const challengeId = fields ? challenge?.challenge_id : undefined;
  const number = fields?.number;
  const expiresInSeconds = fields?.expiresInSeconds;

  useEffect(() => {
    retryRef.current = () => undefined;
    if (challengeId === undefined || number === undefined || expiresInSeconds === undefined) {
      setState({ kind: 'unavailable' });
      return;
    }

    let deadline = Date.now() + expiresInSeconds * 1000;
    let phase: 'waiting' | 'verifying' | 'done' = 'waiting';
    let unmounted = false;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let tickTimer: ReturnType<typeof setInterval> | undefined;

    const secondsLeft = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const stopTimers = () => {
      clearTimeout(pollTimer);
      clearInterval(tickTimer);
    };
    const show = () => setState({ kind: phase === 'verifying' ? 'verifying' : 'waiting', number, secondsLeft: secondsLeft() });
    const end = (next: PushWaitState) => {
      phase = 'done';
      stopTimers();
      setState(next);
    };
    const tick = () => {
      if (phase === 'done') return;
      if (secondsLeft() <= 0) end({ kind: 'expired' });
      else show();
    };
    const startClock = () => {
      clearInterval(tickTimer);
      tickTimer = setInterval(tick, TICK_MS);
    };
    const schedulePoll = () => {
      pollTimer = setTimeout(() => void poll(), POLL_INTERVAL_MS);
    };

    const verify = async () => {
      retryRef.current = () => undefined;
      phase = 'verifying';
      startClock();
      show();
      const result = await verifyPushChallenge(passflow, challengeId);
      if (unmounted || phase !== 'verifying') return;
      switch (result.kind) {
        case 'signed-in':
          phase = 'done';
          stopTimers();
          onSignedInRef.current(result.answer);
          return;
        case 'denied':
          end({ kind: 'refused' });
          return;
        case 'expired':
          end({ kind: 'expired' });
          return;
        case 'sign-in-over':
          end(result);
          return;
        case 'rate-limited':
          end({ kind: 'rate-limited' });
          return;
        case 'failed':
          end(result);
          retryRef.current = () => void verify();
          return;
      }
    };

    const poll = async () => {
      const result = await pushStatus(passflow, challengeId);
      if (unmounted || phase !== 'waiting') return;
      switch (result.kind) {
        case 'pending':
          if (result.expiresInSeconds !== undefined) deadline = Date.now() + result.expiresInSeconds * 1000;
          show();
          schedulePoll();
          return;
        case 'transient':
          schedulePoll();
          return;
        case 'approved':
          void verify();
          return;
        case 'denied':
          end({ kind: 'refused' });
          return;
        case 'expired':
          end({ kind: 'expired' });
          return;
        case 'unavailable':
          end({ kind: 'unavailable' });
          return;
      }
    };

    show();
    startClock();
    schedulePoll();

    return () => {
      unmounted = true;
      retryRef.current = () => undefined;
      stopTimers();
    };
  }, [passflow, challengeId, number, expiresInSeconds]);

  const retry = useCallback(() => retryRef.current(), []);

  return { state, retry };
};
