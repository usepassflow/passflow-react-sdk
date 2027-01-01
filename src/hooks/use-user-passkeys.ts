import type { Passflow, PassflowUserPasskey } from '@passflow/core';
import { useState } from 'react';
import { setupErrorMessageFrom } from '@/utils/auth-error';
import { isUpgradeFailure } from '@/utils/upgrade-failure';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';
import { usePassflow } from './use-passflow';

/** The two kinds of WebAuthn credential a user manages. */
export type WebAuthnKeyKind = 'passkey' | 'security-key';

/** What the hook was doing when it failed: reading the list, or one of the three actions. */
export type UserKeyAction = 'list' | 'add' | 'rename' | 'remove';

export type UseUserPasskeysProps = () => {
  data: PassflowUserPasskey[];
  createUserPasskey: (relaingPartyId?: string) => Promise<void>;
  editUserPasskey: (newName: string, passkeyId: string) => Promise<void>;
  deleteUserPasskey: (passkeyId: string) => Promise<void>;
  /** The first read of the list is in flight. */
  isLoading: boolean;
  /** An add, rename or remove is in flight. The list stays. */
  isBusy: boolean;
  /** The last read or action failed. Cleared when the next action starts. */
  isError: boolean;
  /** Which read or action failed, or null. */
  failedAction: UserKeyAction | null;
  errorMessage: string;
  /** The server has no list of this kind: the first read answered 404. Not an error. */
  isUnavailable: boolean;
};

export type UseUserSecurityKeysProps = () => {
  data: PassflowUserPasskey[];
  createUserSecurityKey: (relyingPartyId?: string) => Promise<void>;
  editUserSecurityKey: (newName: string, securityKeyId: string) => Promise<void>;
  deleteUserSecurityKey: (securityKeyId: string) => Promise<void>;
  /** The first read of the list is in flight. */
  isLoading: boolean;
  /** An add, rename or remove is in flight. The list stays. */
  isBusy: boolean;
  /** The last read or action failed. Cleared when the next action starts. */
  isError: boolean;
  /** Which read or action failed, or null. */
  failedAction: UserKeyAction | null;
  errorMessage: string;
  /** The server has no security key list: the first read answered 404. Not an error. */
  isUnavailable: boolean;
};

type KeyCalls = {
  list: () => Promise<PassflowUserPasskey[]>;
  add: (relyingPartyId?: string) => Promise<void>;
  rename: (name: string, id: string) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
};

const coreCallsFor = (passflow: Passflow, kind: WebAuthnKeyKind): KeyCalls =>
  kind === 'passkey'
    ? {
        list: () => passflow.getUserPasskeys(),
        add: (relyingPartyId) => passflow.addUserPasskey({ relyingPartyId }),
        rename: (name, id) => passflow.renameUserPasskey(name, id),
        remove: (id) => passflow.deleteUserPasskey(id),
      }
    : {
        list: () => passflow.getUserSecurityKeys(),
        add: (relyingPartyId) => passflow.addUserSecurityKey({ relyingPartyId }),
        rename: (name, id) => passflow.renameUserSecurityKey(name, id),
        remove: (id) => passflow.deleteUserSecurityKey(id),
      };

const messageOf = (e: unknown): string => setupErrorMessageFrom(e) ?? (e instanceof Error ? e.message : String(e));

const isNotFound = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { status?: unknown }).status === 404;

/**
 * Lists the signed-in user's passkeys or security keys and adds, renames and removes them. The list is read on mount
 * and again after every action that succeeds. A failed action keeps the list and reports which action failed.
 * `onFirstAdded` is called when a key was added to a list that was read and had none.
 */
export const useUserWebAuthnKeys = (kind: WebAuthnKeyKind, onFirstAdded?: () => void): ReturnType<UseUserPasskeysProps> => {
  const passflow = usePassflow();
  // `null` until a read succeeds.
  const [list, setList] = useState<PassflowUserPasskey[] | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [failedAction, setFailedAction] = useState<UserKeyAction | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isUnavailable, setIsUnavailable] = useState<boolean>(false);
  const calls = coreCallsFor(passflow, kind);

  const fail = (action: UserKeyAction, e: unknown) => {
    setFailedAction(action);
    setErrorMessage(messageOf(e));
  };

  useIsomorphicLayoutEffect(() => {
    const read = async (): Promise<void> => {
      setIsLoading(true);
      setFailedAction(null);
      setErrorMessage('');
      setIsUnavailable(false);
      try {
        setList(await coreCallsFor(passflow, kind).list());
      } catch (e) {
        if (isNotFound(e)) setIsUnavailable(true);
        else fail('list', e);
      } finally {
        setIsLoading(false);
      }
    };
    void read();
  }, [passflow, kind]);

  const run = async (action: Exclude<UserKeyAction, 'list'>, call: () => Promise<unknown>): Promise<void> => {
    setIsBusy(true);
    setFailedAction(null);
    setErrorMessage('');
    try {
      await call();
      setList(await calls.list());
    } catch (e) {
      if (!isUpgradeFailure(e)) fail(action, e);
    } finally {
      setIsBusy(false);
    }
  };

  const add = async (relyingPartyId?: string): Promise<void> => {
    await calls.add(relyingPartyId);
    if (list?.length === 0) onFirstAdded?.();
  };

  return {
    data: list ?? [],
    createUserPasskey: (relyingPartyId) => run('add', () => add(relyingPartyId)),
    editUserPasskey: (newName, id) => run('rename', () => calls.rename(newName, id)),
    deleteUserPasskey: (id) => run('remove', () => calls.remove(id)),
    isLoading,
    isBusy,
    isError: failedAction !== null,
    failedAction,
    errorMessage,
    isUnavailable,
  };
};

export const useUserPasskeys: UseUserPasskeysProps = () => useUserWebAuthnKeys('passkey');

export const useUserSecurityKeys: UseUserSecurityKeysProps = () => {
  const { createUserPasskey, editUserPasskey, deleteUserPasskey, ...rest } = useUserWebAuthnKeys('security-key');
  return {
    ...rest,
    createUserSecurityKey: createUserPasskey,
    editUserSecurityKey: editUserPasskey,
    deleteUserSecurityKey: deleteUserPasskey,
  };
};
