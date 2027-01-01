import { PassflowError } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useUserPasskeys, useUserSecurityKeys } from '@/hooks';
import { createMockPassflow } from '@/test/utils/test-passflow';
import { usePassflow } from '../use-passflow';
import { useUserWebAuthnKeys } from '../use-user-passkeys';

vi.mock('../use-passflow', () => ({ usePassflow: vi.fn() }));

function collection(prefix: string) {
  const keys = new Map([[prefix + '-1', prefix + ' primary']]);
  return {
    list: vi.fn(async () => Array.from(keys, ([id, name]) => ({ id, name }))),
    add: vi.fn(async ({ relyingPartyId }: { relyingPartyId: string }) => {
      if (relyingPartyId !== 'example.com') throw new Error('Wrong RP');
      keys.set(prefix + '-2', prefix + ' backup');
    }),
    rename: vi.fn(async (name: string, id: string) => {
      if (!keys.has(id)) throw new Error('Unknown key');
      keys.set(id, name);
    }),
    remove: vi.fn(async (id: string) => {
      if (!keys.delete(id)) throw new Error('Unknown key');
    }),
  };
}

function setup() {
  const passkeys = collection('passkey');
  const securityKeys = collection('security-key');
  const api = {
    ...createMockPassflow(),
    getUserPasskeys: passkeys.list,
    addUserPasskey: passkeys.add,
    renameUserPasskey: passkeys.rename,
    deleteUserPasskey: passkeys.remove,
    getUserSecurityKeys: securityKeys.list,
    addUserSecurityKey: securityKeys.add,
    renameUserSecurityKey: securityKeys.rename,
    deleteUserSecurityKey: securityKeys.remove,
  };
  vi.mocked(usePassflow).mockReturnValue(api as unknown as ReturnType<typeof usePassflow>);
  return { passkeys, securityKeys };
}

function usePasskeyList() {
  const {
    data,
    createUserPasskey: add,
    editUserPasskey: rename,
    deleteUserPasskey: remove,
    isError,
    isBusy,
    errorMessage,
  } = useUserPasskeys();
  return { data, add, rename, remove, isError, isBusy, errorMessage };
}

function useSecurityKeyList() {
  const {
    data,
    createUserSecurityKey: add,
    editUserSecurityKey: rename,
    deleteUserSecurityKey: remove,
    isError,
    isBusy,
    errorMessage,
  } = useUserSecurityKeys();
  return { data, add, rename, remove, isError, isBusy, errorMessage };
}

for (const [kind, useList] of [
  ['passkey', usePasskeyList],
  ['security-key', useSecurityKeyList],
] as const) {
  describe('REQ-3 ' + kind + ' management', () => {
    const original = { id: kind + '-1', name: kind + ' primary' };
    const backup = { id: kind + '-2', name: kind + ' backup' };

    it('loads only this collection and reflects add, rename and remove', async () => {
      setup();
      const { result } = renderHook(useList);
      await waitFor(() => expect(result.current.data).toEqual([original]));
      await act(async () => {
        await result.current.add('example.com');
      });
      await waitFor(() => expect(result.current.data).toEqual(expect.arrayContaining([original, backup])));
      await act(async () => {
        await result.current.rename('Travel key', backup.id);
      });
      await waitFor(() => expect(result.current.data).toContainEqual({ ...backup, name: 'Travel key' }));
      await act(async () => {
        await result.current.remove(original.id);
      });
      await waitFor(() => expect(result.current.data).toEqual([{ ...backup, name: 'Travel key' }]));
    });

    it('keeps the rows on cancellation and clears the error when retry starts', async () => {
      const { passkeys, securityKeys } = setup();
      const boundary = kind === 'passkey' ? passkeys : securityKeys;
      boundary.add.mockRejectedValueOnce(new Error('Prompt cancelled'));
      const { result } = renderHook(useList);
      await waitFor(() => expect(result.current.data).toEqual([original]));
      await act(async () => {
        await result.current.add('example.com');
      });
      expect(result.current.isError).toBe(true);
      expect(result.current.data).toEqual([original]);

      let finish!: () => void;
      boundary.add.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      let pending!: ReturnType<typeof result.current.add>;
      act(() => {
        pending = result.current.add('example.com');
      });
      await waitFor(() => expect(result.current.isBusy).toBe(true));
      expect(result.current.isError).toBe(false);
      expect(result.current.errorMessage).toBeFalsy();
      expect(result.current.data).toEqual([original]);
      await act(async () => {
        finish();
        await pending;
      });
      expect(result.current.isBusy).toBe(false);
      expect(result.current.isError).toBe(false);
    });
  });
}

const refusedRead = (status: number) =>
  new PassflowError({ id: `error.http.${status}`, message: 'Request failed', status, location: '/user/webauthn', time: '' });

describe('security key list read on a server without security keys', () => {
  it('reports a 404 as unavailable, not as an error', async () => {
    const { securityKeys } = setup();
    securityKeys.list.mockRejectedValueOnce(refusedRead(404));
    const { result } = renderHook(useUserSecurityKeys);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isUnavailable).toBe(true);
    expect(result.current.isError).toBe(false);
    expect(result.current.failedAction).toBeNull();
  });

  it('still reports any other failed read as an error', async () => {
    const { securityKeys } = setup();
    securityKeys.list.mockRejectedValueOnce(refusedRead(500));
    const { result } = renderHook(useUserSecurityKeys);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isUnavailable).toBe(false);
    expect(result.current.failedAction).toBe('list');
  });
});

describe('the first key of a kind', () => {
  const open = async () => {
    const onFirstAdded = vi.fn();
    const { result } = renderHook(() => useUserWebAuthnKeys('passkey', onFirstAdded));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const add = () => act(() => result.current.createUserPasskey('example.com'));
    return { onFirstAdded, add };
  };

  it('is reported once, and not for the next one', async () => {
    const { passkeys } = setup();
    passkeys.list.mockResolvedValueOnce([]);
    const { onFirstAdded, add } = await open();
    await add();
    expect(onFirstAdded).toHaveBeenCalledTimes(1);
    await add();
    expect(onFirstAdded).toHaveBeenCalledTimes(1);
  });

  it('is not reported when the person has a key already', async () => {
    setup();
    const { onFirstAdded, add } = await open();
    await add();
    expect(onFirstAdded).not.toHaveBeenCalled();
  });

  it('is not reported when the list could not be read, also after a failed add', async () => {
    const { passkeys } = setup();
    passkeys.list.mockRejectedValueOnce(new Error('Network error'));
    passkeys.add.mockRejectedValueOnce(new Error('Prompt closed'));
    const { onFirstAdded, add } = await open();
    await add();
    await add();
    expect(onFirstAdded).not.toHaveBeenCalled();
  });

  it('is not reported when the add fails, and is when the next try works', async () => {
    const { passkeys } = setup();
    passkeys.list.mockResolvedValueOnce([]);
    passkeys.add.mockRejectedValueOnce(new Error('Prompt closed'));
    const { onFirstAdded, add } = await open();
    await add();
    expect(onFirstAdded).not.toHaveBeenCalled();
    await add();
    expect(onFirstAdded).toHaveBeenCalledTimes(1);
  });
});
