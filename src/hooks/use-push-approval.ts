import { useEffect, useMemo, useRef, useState } from 'react';
import {
  approvalDecide,
  approvalInfo,
  type PushApprovalDecideResult,
  type PushApprovalDecision,
  type PushApprovalInfo,
  type PushApprovalInfoResult,
} from '@/push/api-approval';
import { getDeviceProofSigner } from '@/push/core-bridge';
import { pushApprovalAnswerFailedMessage, pushApprovalWrongNumberMessage } from '@/push/messages/approval';
import { usePassflow } from './use-passflow';

const NUMBER_LENGTH = 6;

export type PushApprovalView =
  | { kind: 'loading' }
  | { kind: 'form'; info: PushApprovalInfo; number: string; busy: boolean; error: string | null }
  /** This browser's answer landed. */
  | { kind: 'answered'; state: 'approved' | 'denied' }
  /** The request was answered before, here or elsewhere; `state` when the server names it. */
  | { kind: 'decided'; state?: 'approved' | 'denied' }
  | { kind: 'expired' }
  /** The third wrong number ended the request. */
  | { kind: 'last-try' }
  | { kind: 'cannot-approve' }
  | { kind: 'rate-limited' }
  | { kind: 'failed'; during: 'load' | 'answer' }
  /** No request id to read. */
  | { kind: 'invalid' };

export type UsePushApprovalReturn = {
  view: PushApprovalView;
  setNumber: (number: string) => void;
  approve: () => void;
  deny: () => void;
  /** Reads the request again, after a failed or rate-limited load. */
  reload: () => void;
};

const viewFromInfo = (result: PushApprovalInfoResult): PushApprovalView => {
  switch (result.kind) {
    case 'info': {
      const { info } = result;
      if (info.state === 'pending') return { kind: 'form', info, number: '', busy: false, error: null };
      if (info.state === 'expired') return { kind: 'expired' };
      return { kind: 'decided', state: info.state };
    }
    case 'decided':
      return { kind: 'decided', state: result.state };
    case 'expired':
    case 'cannot-approve':
    case 'rate-limited':
      return { kind: result.kind };
    case 'unavailable':
    case 'failed':
      return { kind: 'failed', during: 'load' };
  }
};

type FormView = Extract<PushApprovalView, { kind: 'form' }>;

const viewAfterAnswer = (form: FormView, result: PushApprovalDecideResult): PushApprovalView => {
  switch (result.kind) {
    case 'answered':
      return { kind: 'answered', state: result.state };
    case 'wrong-number':
      return result.attemptsLeft > 0
        ? { ...form, number: '', busy: false, error: pushApprovalWrongNumberMessage(result.attemptsLeft) }
        : { kind: 'last-try' };
    case 'decided':
      return { kind: 'decided', state: result.state };
    case 'expired':
    case 'cannot-approve':
    case 'rate-limited':
      return { kind: result.kind };
    case 'unavailable':
    case 'failed':
      return { ...form, busy: false, error: pushApprovalAnswerFailedMessage };
  }
};

/**
 * The approving browser's side of a push sign-in: reads the request `challengeId` names, then sends the user's
 * approval with the number from the sign-in screen, or a refusal. Needs no session; every request carries a device
 * proof from the key core enrolled on this browser, and without one the view is `cannot-approve`.
 */
export const usePushApproval = (challengeId: string | null): UsePushApprovalReturn => {
  const passflow = usePassflow();
  const sign = useMemo(() => getDeviceProofSigner(passflow), [passflow]);
  const [view, setView] = useState<PushApprovalView>(challengeId ? { kind: 'loading' } : { kind: 'invalid' });
  const [loadAttempt, setLoadAttempt] = useState(0);

  // Once per mount and per load attempt: every read spends a device proof and counts against the device rate limit.
  // `passflow` is left out so a replaced instance does not reload the request.
  const requested = useRef<string | null>(null);
  useEffect(() => {
    if (!challengeId) {
      requested.current = null;
      setView({ kind: 'invalid' });
      return;
    }
    const key = `${challengeId}:${loadAttempt}`;
    if (requested.current === key) return;
    requested.current = key;
    setView({ kind: 'loading' });
    void approvalInfo(passflow, challengeId, sign).then((result) => {
      if (requested.current === key) setView(viewFromInfo(result));
    });
  }, [challengeId, loadAttempt]);

  const answer = async (decision: PushApprovalDecision) => {
    if (!challengeId || view.kind !== 'form' || view.busy) return;
    const form: FormView = { ...view, busy: true, error: null };
    setView(form);
    const key = requested.current;
    const result = await approvalDecide(passflow, challengeId, decision, sign);
    // The answer is for a request, or a read of it, that is no longer on screen.
    if (requested.current !== key) return;
    setView((current) => (current.kind === 'form' ? viewAfterAnswer(form, result) : current));
  };

  return {
    view,
    setNumber: (number) => {
      const digits = number.replace(/\D/g, '').slice(0, NUMBER_LENGTH);
      setView((current) => (current.kind === 'form' && !current.busy ? { ...current, number: digits } : current));
    },
    approve: () => {
      if (view.kind !== 'form' || view.number.length !== NUMBER_LENGTH) return;
      void answer({ approve: true, number: view.number });
    },
    deny: () => void answer({ approve: false }),
    reload: () => setLoadAttempt((attempt) => attempt + 1),
  };
};
