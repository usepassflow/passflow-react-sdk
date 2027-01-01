import { useCallback, useMemo, useRef, useState } from 'react';
import { isUpgradeFailure } from '@/utils/upgrade-failure';
import {
  USER_RECOVERY_STEP_UP_REQUIRED_ERROR_ID,
  type UserRecoveryBypassCode,
  type UserRecoveryCleared,
  type UserRecoveryClient,
  UserRecoveryError,
  type UserRecoveryResetLink,
} from '@/utils/user-recovery-client';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';
import { useUpgrade } from './use-upgrade';

export type UserRecoveryAction = 'reset_link' | 'clear' | 'bypass_code';

export type UserRecoveryPhase =
  | { kind: 'idle' }
  | { kind: 'confirm'; action: UserRecoveryAction }
  | { kind: 'working'; action: UserRecoveryAction }
  | { kind: 'done'; action: 'reset_link'; result: UserRecoveryResetLink }
  | { kind: 'done'; action: 'clear'; result: UserRecoveryCleared }
  | { kind: 'code'; result: UserRecoveryBypassCode }
  /** The server wants a fresher, stronger sign-in and none was obtained. */
  | { kind: 'step_up'; action: UserRecoveryAction }
  | { kind: 'failed'; action: UserRecoveryAction; error: unknown };

export type UseUserRecoveryProps = {
  userId: string;
  client: UserRecoveryClient;
  /** The app a reset link is sent through. The `reset_link` action fails without it. */
  appId?: string;
  /**
   * Called when the server asks for a step-up before a recovery action. Resolve
   * `true` once the administrator's session is strong enough: the action is then
   * retried once. Without it, the `UpgradeProvider`'s prompt is used when one
   * is present.
   */
  onStepUpRequired?: () => Promise<boolean>;
};

export type UseUserRecoveryResult = {
  phase: UserRecoveryPhase;
  /** Opens the confirmation step for an action. */
  ask: (action: UserRecoveryAction) => void;
  /** Leaves the confirmation (or a notice) without doing anything. */
  cancel: () => void;
  /** Runs the confirmed action. */
  confirm: () => Promise<void>;
  /** Back to the actions. The bypass code is dropped: it is shown once. */
  done: () => void;
};

const isStepUpRequired = (error: unknown): boolean =>
  error instanceof UserRecoveryError && error.status === 403 && error.id === USER_RECOVERY_STEP_UP_REQUIRED_ERROR_ID;

/**
 * Runs the recovery actions of one user, each after a confirmation.
 *
 * `userId` can change at any time: the phase goes back to `idle`. An action started for the old user then shows nothing on
 * the new one, and a step-up it opened sends nothing once it settles.
 */
export const useUserRecovery = ({ userId, client, appId, onStepUpRequired }: UseUserRecoveryProps): UseUserRecoveryResult => {
  const [phase, setPhase] = useState<UserRecoveryPhase>({ kind: 'idle' });
  const { enabled: upgradeEnabled, elevate } = useUpgrade();

  // A new object when the user changes, so an action that holds another one is over.
  const user = useMemo(() => ({ userId }), [userId]);
  const shown = useRef(user);

  useIsomorphicLayoutEffect(() => {
    shown.current = user;
    setPhase({ kind: 'idle' });
  }, [user]);

  const run = useCallback(
    async (action: UserRecoveryAction): Promise<UserRecoveryPhase> => {
      switch (action) {
        case 'reset_link': {
          if (!appId) throw new Error('An app id is required to send a reset link');
          return { kind: 'done', action, result: await client.sendResetLink(userId, appId) };
        }
        case 'clear':
          return { kind: 'done', action, result: await client.clearSecondFactors(userId) };
        case 'bypass_code':
          return { kind: 'code', result: await client.issueBypassCode(userId) };
      }
    },
    [appId, client, userId],
  );

  const stepUp = useCallback(async (): Promise<boolean> => {
    if (onStepUpRequired) return onStepUpRequired();
    if (!upgradeEnabled) return false;
    const settled = await elevate({ acrValues: '2' });
    return settled?.status === 'success';
  }, [elevate, onStepUpRequired, upgradeEnabled]);

  const execute = useCallback(
    async (action: UserRecoveryAction) => {
      const show = (next: UserRecoveryPhase) => {
        if (shown.current === user) setPhase(next);
      };

      show({ kind: 'working', action });
      try {
        show(await run(action));
        return;
      } catch (error) {
        if (shown.current !== user) return;
        if (isUpgradeFailure(error)) return show({ kind: 'confirm', action });
        if (!isStepUpRequired(error)) {
          show({ kind: 'failed', action, error });
          return;
        }
      }

      let elevated = false;
      try {
        elevated = await stepUp();
      } catch {
        elevated = false;
      }
      if (shown.current !== user) return;
      if (!elevated) {
        show({ kind: 'step_up', action });
        return;
      }

      try {
        show(await run(action));
      } catch (error) {
        show(isStepUpRequired(error) ? { kind: 'step_up', action } : { kind: 'failed', action, error });
      }
    },
    [run, stepUp, user],
  );

  const ask = useCallback((action: UserRecoveryAction) => setPhase({ kind: 'confirm', action }), []);
  const cancel = useCallback(() => setPhase({ kind: 'idle' }), []);
  const done = useCallback(() => setPhase({ kind: 'idle' }), []);

  const confirm = useCallback(async () => {
    if (phase.kind !== 'confirm' && phase.kind !== 'failed') return;
    await execute(phase.action);
  }, [execute, phase]);

  return { phase, ask, cancel, confirm, done };
};
