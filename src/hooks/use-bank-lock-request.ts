import type { BankLockRequest, BankLockSignStart } from '@passflow/core';
import { useCallback, useRef, useState } from 'react';
import { type BankLockFailure, bankLockFailureOn, requirePerson, withBankLockStepUp } from '@/utils/bank-lock';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';
import { usePassflow } from './use-passflow';
import { useShownTo } from './use-shown-to';
import { useUpgrade } from './use-upgrade';

/** Where the page of one bank-lock request stands. */
export type BankLockRequestPhase =
  | { kind: 'loading' }
  | { kind: 'load_failed'; failure: BankLockFailure }
  /** The request is shown. `done` names the action that just succeeded, `failure` why the last one did not. */
  | { kind: 'ready'; done?: 'signed' | 'vetoed' | 'withdrawn'; failure?: BankLockFailure }
  /** The sign start answered: its hash is shown and the key is not touched until `finishSign`. `busy` while it is. */
  | { kind: 'sign'; start: BankLockSignStart; busy: boolean }
  | { kind: 'confirm'; action: 'veto' | 'withdraw'; busy: boolean }
  /** The server wants a stronger sign-in and no step-up can run in this app: the request's `approval_url` asks for one. */
  | { kind: 'step_up' }
  /** This page's origin may not sign: the request's `approval_url` can. */
  | { kind: 'origin' };

export type UseBankLockRequestResult = {
  /** The request as the server sent it; null until it is read. */
  request: BankLockRequest | null;
  phase: BankLockRequestPhase;
  /** True between pressing Sign and the sign start's answer. */
  signStarting: boolean;
  /** Reads the request again, for the person signed in now. */
  reload: () => void;
  /** Asks the server for a sign start and moves to the `sign` phase. The security key is not touched. */
  startSign: () => Promise<void>;
  /** Has the security key sign the start of the `sign` phase. Call it from a click: the browser's key prompt needs one. */
  finishSign: () => Promise<void>;
  /** Opens the confirmation of a veto, or of a withdrawal, which is a rejection when an approver does it. */
  ask: (action: 'veto' | 'withdraw') => void;
  /** Runs the confirmed action. */
  confirm: () => Promise<void>;
  /** Back to the request, dropping `done`, `failure` and a sign start. */
  back: () => void;
};

/**
 * Where a failed action leaves the page. A step-up that did not succeed shows nothing here: the prompt already told the
 * user why. Where no step-up can run in this app, the page points at the Passflow page. A changed person leaves the
 * request, which is not theirs.
 */
const phaseAfter = (failure: BankLockFailure): BankLockRequestPhase => {
  switch (failure.kind) {
    case 'not_configured':
    case 'person_changed':
      return { kind: 'load_failed', failure };
    case 'origin':
      return { kind: 'origin' };
    case 'step_up':
      return { kind: 'ready' };
    case 'step_up_elsewhere':
      return { kind: 'step_up' };
    default:
      return { kind: 'ready', failure };
  }
};

/**
 * One held bank-lock request of a tenant for the signed-in user: reads it, signs it with a security key in two steps
 * (the hash first, the key second), vetoes it and withdraws it. A veto the server refuses for a weak sign-in opens the
 * step-up prompt and is sent once more. With a hosted session, each write but the signature itself first checks that the
 * same person is signed in.
 *
 * The request is read on mount and when an id changes, never on a timer. A successful action replaces it with the
 * server's answer. An action the server refused reads the request once more, so the page shows what can still be done.
 * Any other failure leaves the request as it was.
 *
 * The ids can change at any time. An action started for the old ones then shows nothing on the new request, and a step-up
 * it opened sends nothing once it settles.
 */
export const useBankLockRequest = (tenantId: string, requestId: string): UseBankLockRequestResult => {
  const passflow = usePassflow();
  const { elevate } = useUpgrade();
  const [request, setRequest] = useState<BankLockRequest | null>(null);
  const [phase, setPhase] = useState<BankLockRequestPhase>({ kind: 'loading' });
  const [signStarting, setSignStarting] = useState<boolean>(false);
  const shownTo = useShownTo();

  // The read whose answer still counts: one for other ids, or an earlier one, is dropped.
  const reading = useRef<object | null>(null);

  const load = useCallback(() => {
    const read = {};
    reading.current = read;
    setRequest(null);
    setPhase({ kind: 'loading' });
    passflow.bankLock.getRequest(tenantId, requestId).then(
      (loaded) => {
        if (reading.current !== read) return;
        setRequest(loaded);
        setPhase({ kind: 'ready' });
      },
      (error: unknown) => {
        if (reading.current !== read) return;
        setPhase({ kind: 'load_failed', failure: bankLockFailureOn(passflow, shownTo.current, error) });
      },
    );
  }, [passflow, tenantId, requestId, shownTo]);

  // The `load` of the ids on screen. It is a new function when they change, so an action that holds another one is over.
  const shown = useRef(load);

  useIsomorphicLayoutEffect(() => {
    shown.current = load;
    setSignStarting(false);
    load();
    return () => {
      reading.current = null;
    };
  }, [load]);

  const reload = useCallback(() => {
    const session = passflow.hostedSession;
    if (!session) return load();
    const read = {};
    reading.current = read;
    setRequest(null);
    setPhase({ kind: 'loading' });
    void session.refresh().then((state) => {
      // A signed-out page stays on loading: the provider goes to sign-in.
      if (reading.current !== read || state.status === 'signed-out') return;
      if (state.status !== 'signed-in') return setPhase({ kind: 'load_failed', failure: { kind: 'person_changed' } });
      shownTo.current = state.session.sub;
      load();
    });
  }, [passflow, shownTo, load]);

  // A 4xx answer is the server refusing the action: its copy of the request may have moved on, so it is read once
  // more. The failure stays on screen either way, and a failed read keeps the request that is shown.
  const failed = useCallback(
    async (error: unknown) => {
      if (shown.current !== load) return;
      const failure = bankLockFailureOn(passflow, shownTo.current, error);
      setPhase(phaseAfter(failure));
      if (failure.kind === 'person_changed') setRequest(null);
      if (failure.kind !== 'error' || failure.status === null || failure.status < 400 || failure.status >= 500) return;
      try {
        const updated = await passflow.bankLock.getRequest(tenantId, requestId);
        if (shown.current === load) setRequest(updated);
      } catch {
        // The request on screen stays.
      }
    },
    [passflow, tenantId, requestId, shownTo, load],
  );

  const startSign = useCallback(async () => {
    setSignStarting(true);
    setPhase({ kind: 'ready' });
    try {
      await requirePerson(passflow, shownTo.current);
      if (shown.current !== load) return;
      const start = await passflow.bankLock.startSign(tenantId, requestId);
      if (shown.current !== load) return;
      setPhase({ kind: 'sign', start, busy: false });
    } catch (error) {
      void failed(error);
    } finally {
      if (shown.current === load) setSignStarting(false);
    }
  }, [passflow, tenantId, requestId, shownTo, load, failed]);

  const finishSign = useCallback(async () => {
    if (phase.kind !== 'sign' || phase.busy) return;
    const { start } = phase;
    setPhase({ kind: 'sign', start, busy: true });
    try {
      // No session read here: the key prompt needs the click, startSign has checked, and the challenge is that person's.
      const signed = await passflow.bankLock.finishSign(tenantId, requestId, start);
      if (shown.current !== load) return;
      setRequest(signed);
      setPhase({ kind: 'ready', done: 'signed' });
    } catch (error) {
      void failed(error);
    }
  }, [passflow, tenantId, requestId, phase, load, failed]);

  const ask = useCallback((action: 'veto' | 'withdraw') => setPhase({ kind: 'confirm', action, busy: false }), []);

  const confirm = useCallback(async () => {
    if (phase.kind !== 'confirm' || phase.busy) return;
    const { action } = phase;
    setPhase({ kind: 'confirm', action, busy: true });
    try {
      const send = async () => {
        await requirePerson(passflow, shownTo.current);
        // `failed` drops this: it only stops the write.
        if (shown.current !== load) throw new Error('The ids changed');
        return action === 'veto'
          ? passflow.bankLock.veto(tenantId, requestId)
          : passflow.bankLock.cancelRequest(tenantId, requestId);
      };
      const stepUp: typeof elevate = async (options) => (shown.current === load ? elevate(options) : null);
      const updated = await (action === 'veto' ? withBankLockStepUp(send, stepUp) : send());
      if (shown.current !== load) return;
      setRequest(updated);
      setPhase({ kind: 'ready', done: action === 'veto' ? 'vetoed' : 'withdrawn' });
    } catch (error) {
      void failed(error);
    }
  }, [passflow, tenantId, requestId, phase, elevate, shownTo, load, failed]);

  const back = useCallback(() => setPhase({ kind: 'ready' }), []);

  return { request, phase, signStarting, reload, startSign, finishSign, ask, confirm, back };
};
