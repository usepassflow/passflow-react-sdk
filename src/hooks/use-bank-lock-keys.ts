import type { BankLockKey } from '@passflow/core';
import { useCallback, useRef, useState } from 'react';
import { type BankLockFailure, bankLockFailureFrom, withBankLockStepUp } from '@/utils/bank-lock';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';
import { usePassflow } from './use-passflow';
import { useUpgrade } from './use-upgrade';

/** Where the page of the user's bank-lock keys stands. */
export type BankLockKeysPhase =
  | { kind: 'loading' }
  | { kind: 'load_failed'; failure: BankLockFailure }
  /** The list is shown. `done` names the action that just succeeded, `failure` why the last one did not. */
  | { kind: 'ready'; done?: 'added' | 'removed'; failure?: BankLockFailure }
  /** A key is being registered: the browser's key prompt is open, or about to be. */
  | { kind: 'adding' }
  | { kind: 'confirm_remove'; keyId: string; busy: boolean }
  /** This page's origin may not register a key. */
  | { kind: 'origin' };

export type UseBankLockKeysResult = {
  /** The user's keys as the server sent them. */
  keys: BankLockKey[];
  phase: BankLockKeysPhase;
  /** Reads the list again. */
  reload: () => void;
  /** Registers a security key under `name`; a name of only spaces counts as none. On success the key joins `keys`. */
  add: (name?: string) => Promise<void>;
  /** Opens the confirmation of a key's removal. */
  askRemove: (keyId: string) => void;
  /** Removes the confirmed key. On success it leaves `keys` without a new read. */
  confirmRemove: () => Promise<void>;
  /** Back to the list, dropping `done` and `failure`. */
  back: () => void;
};

/**
 * Where a failed action leaves the page. A step-up that did not succeed shows nothing here: the prompt already told the
 * user why. Where no step-up can run in this app, the list says so. A changed person leaves the list, which is not theirs.
 */
const phaseAfter = (failure: BankLockFailure): BankLockKeysPhase => {
  switch (failure.kind) {
    case 'not_configured':
    case 'person_changed':
      return { kind: 'load_failed', failure };
    case 'origin':
      return { kind: 'origin' };
    case 'step_up':
      return { kind: 'ready' };
    default:
      return { kind: 'ready', failure };
  }
};

/**
 * The signed-in user's bank-lock security keys: lists them, registers a new one and removes one. An add the server
 * refuses for a weak or old sign-in opens the step-up prompt and is sent once more.
 *
 * The list is read on mount, never on a timer.
 */
export const useBankLockKeys = (): UseBankLockKeysResult => {
  const passflow = usePassflow();
  const { elevate } = useUpgrade();
  const [keys, setKeys] = useState<BankLockKey[]>([]);
  const [phase, setPhase] = useState<BankLockKeysPhase>({ kind: 'loading' });

  // The read whose answer still counts: an earlier one is dropped.
  const reading = useRef<object | null>(null);

  const reload = useCallback(() => {
    const read = {};
    reading.current = read;
    setPhase({ kind: 'loading' });
    passflow.bankLock.listKeys().then(
      (loaded) => {
        if (reading.current !== read) return;
        setKeys(loaded);
        setPhase({ kind: 'ready' });
      },
      (error: unknown) => {
        if (reading.current !== read) return;
        setPhase({ kind: 'load_failed', failure: bankLockFailureFrom(error, passflow.hostedSession !== undefined) });
      },
    );
  }, [passflow]);

  useIsomorphicLayoutEffect(() => {
    reload();
    return () => {
      reading.current = null;
    };
  }, [reload]);

  const add = useCallback(
    async (name?: string) => {
      const given = name?.trim() || undefined;
      setPhase({ kind: 'adding' });
      try {
        const key = await withBankLockStepUp(() => passflow.bankLock.addKey(given), elevate);
        setKeys((current) => [...current, key]);
        setPhase({ kind: 'ready', done: 'added' });
      } catch (error) {
        setPhase(phaseAfter(bankLockFailureFrom(error, passflow.hostedSession !== undefined)));
      }
    },
    [passflow, elevate],
  );

  const askRemove = useCallback((keyId: string) => setPhase({ kind: 'confirm_remove', keyId, busy: false }), []);

  const confirmRemove = useCallback(async () => {
    if (phase.kind !== 'confirm_remove' || phase.busy) return;
    const { keyId } = phase;
    setPhase({ kind: 'confirm_remove', keyId, busy: true });
    try {
      await passflow.bankLock.deleteKey(keyId);
      setKeys((current) => current.filter((key) => key.id !== keyId));
      setPhase({ kind: 'ready', done: 'removed' });
    } catch (error) {
      setPhase(phaseAfter(bankLockFailureFrom(error, passflow.hostedSession !== undefined)));
    }
  }, [passflow, phase]);

  const back = useCallback(() => setPhase({ kind: 'ready' }), []);

  return { keys, phase, reload, add, askRemove, confirmRemove, back };
};
