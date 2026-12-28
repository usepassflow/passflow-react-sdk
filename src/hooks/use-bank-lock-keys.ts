import type { BankLockKey } from '@passflow/core';
import { useCallback, useRef, useState } from 'react';
import { type BankLockFailure, bankLockFailureOn, requirePerson, withBankLockStepUp } from '@/utils/bank-lock';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';
import { usePassflow } from './use-passflow';
import { useShownTo } from './use-shown-to';
import { useUpgrade } from './use-upgrade';

/** Where the page of the user's bank-lock keys stands. */
export type BankLockKeysPhase =
  | { kind: 'loading' }
  | { kind: 'load_failed'; failure: BankLockFailure }
  /** The list is shown. */
  | { kind: 'ready' }
  /** The name of a new key is asked for. After a failed add, `name` is the one given to it and `failure` says why. */
  | { kind: 'naming'; name: string; failure?: BankLockFailure }
  /** A key is being registered: the browser's key prompt is open, or about to be. */
  | { kind: 'adding' }
  /** A key was added, under the name the server gave back. */
  | { kind: 'added'; name: string }
  /** `failure` says why the last try to remove the key failed. */
  | { kind: 'confirm_remove'; keyId: string; busy: boolean; failure?: BankLockFailure }
  /** This page's origin may not register a key. */
  | { kind: 'origin' };

export type UseBankLockKeysResult = {
  /** The user's keys as the server sent them. */
  keys: BankLockKey[];
  phase: BankLockKeysPhase;
  /** Reads the list again, for the person signed in now. */
  reload: () => void;
  /** Opens the step that asks for a new key's name. */
  askAdd: () => void;
  /** Registers a security key under `name`; a name of only spaces counts as none. On success the key joins `keys`. */
  add: (name?: string) => Promise<void>;
  /** Opens the confirmation of a key's removal. */
  askRemove: (keyId: string) => void;
  /** Removes the confirmed key. On success it leaves `keys` without a new read. */
  confirmRemove: () => Promise<void>;
  /** Back to the list. */
  back: () => void;
};

/** The step a failed action goes back to. */
type FailedStep = Extract<BankLockKeysPhase, { kind: 'naming' | 'confirm_remove' }>;

/**
 * Where a failed action leaves the page: on the `step` it came from, with the reason. A step-up that did not succeed
 * shows nothing here: the prompt already told the user why. A changed person leaves the page, whose keys are not theirs.
 */
const phaseAfter = (failure: BankLockFailure, step: FailedStep): BankLockKeysPhase => {
  switch (failure.kind) {
    case 'not_configured':
    case 'person_changed':
      return { kind: 'load_failed', failure };
    case 'origin':
      return { kind: 'origin' };
    case 'step_up':
      return step;
    default:
      return { ...step, failure };
  }
};

/**
 * The signed-in user's bank-lock security keys: lists them, registers a new one and removes one. An add the server
 * refuses for a weak or old sign-in opens the step-up prompt and is sent once more. With a hosted session, each write
 * first checks that the same person is signed in.
 *
 * The list is read on mount, never on a timer.
 */
export const useBankLockKeys = (): UseBankLockKeysResult => {
  const passflow = usePassflow();
  const { elevate } = useUpgrade();
  const [keys, setKeys] = useState<BankLockKey[]>([]);
  const [phase, setPhase] = useState<BankLockKeysPhase>({ kind: 'loading' });
  const shownTo = useShownTo();

  // The read whose answer still counts: an earlier one is dropped.
  const reading = useRef<object | null>(null);

  const load = useCallback(() => {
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
        setPhase({ kind: 'load_failed', failure: bankLockFailureOn(passflow, shownTo.current, error) });
      },
    );
  }, [passflow, shownTo]);

  useIsomorphicLayoutEffect(() => {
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
    setKeys([]);
    setPhase({ kind: 'loading' });
    void session.refresh().then((state) => {
      // A signed-out page stays on loading: the provider goes to sign-in.
      if (reading.current !== read || state.status === 'signed-out') return;
      if (state.status !== 'signed-in') return setPhase({ kind: 'load_failed', failure: { kind: 'person_changed' } });
      shownTo.current = state.session.sub;
      load();
    });
  }, [passflow, shownTo, load]);

  const failed = useCallback(
    (error: unknown, step: FailedStep) => {
      const failure = bankLockFailureOn(passflow, shownTo.current, error);
      if (failure.kind === 'person_changed') setKeys([]);
      setPhase(phaseAfter(failure, step));
    },
    [passflow, shownTo],
  );

  const askAdd = useCallback(() => setPhase({ kind: 'naming', name: '' }), []);

  const add = useCallback(
    async (name?: string) => {
      const given = name?.trim() || undefined;
      setPhase({ kind: 'adding' });
      try {
        const key = await withBankLockStepUp(async () => {
          await requirePerson(passflow, shownTo.current);
          return passflow.bankLock.addKey(given);
        }, elevate);
        setKeys((current) => [...current, key]);
        setPhase({ kind: 'added', name: key.name });
      } catch (error) {
        failed(error, { kind: 'naming', name: name ?? '' });
      }
    },
    [passflow, elevate, shownTo, failed],
  );

  const askRemove = useCallback((keyId: string) => setPhase({ kind: 'confirm_remove', keyId, busy: false }), []);

  const confirmRemove = useCallback(async () => {
    if (phase.kind !== 'confirm_remove' || phase.busy) return;
    const { keyId } = phase;
    setPhase({ kind: 'confirm_remove', keyId, busy: true });
    try {
      await requirePerson(passflow, shownTo.current);
      await passflow.bankLock.deleteKey(keyId);
      setKeys((current) => current.filter((key) => key.id !== keyId));
      setPhase({ kind: 'ready' });
    } catch (error) {
      failed(error, { kind: 'confirm_remove', keyId, busy: false });
    }
  }, [passflow, phase, shownTo, failed]);

  const back = useCallback(() => setPhase({ kind: 'ready' }), []);

  return { keys, phase, reload, askAdd, add, askRemove, confirmRemove, back };
};
