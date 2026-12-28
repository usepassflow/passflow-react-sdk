import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBankLockKeys } from '@/hooks/use-bank-lock-keys';
import { usePassflow } from '@/hooks/use-passflow';
import { useUpgrade } from '@/hooks/use-upgrade';
import { challengeError, elevated, refusal } from '@/test/bank-lock-errors';
import { deferred, keyBlocked, keyFixture, notConfigured, origin } from '@/test/bank-lock-fixtures';

vi.mock('@/hooks/use-passflow', () => ({ usePassflow: vi.fn() }));
vi.mock('@/hooks/use-upgrade', () => ({ useUpgrade: vi.fn() }));

const bankLock = { listKeys: vi.fn(), addKey: vi.fn(), deleteKey: vi.fn() };
const elevate = vi.fn();
const setUpgrade = (enabled: boolean) =>
  vi.mocked(useUpgrade).mockReturnValue({ enabled, elevate } as ReturnType<typeof useUpgrade>);
const desk = keyFixture();
const travel = keyFixture({ id: 'travel-key', name: 'Travel key' });

const ready = async () => {
  const { result } = renderHook(() => useBankLockKeys());
  await waitFor(() => expect(result.current.phase.kind).toBe('ready'));
  return result;
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(usePassflow).mockReturnValue({ bankLock } as unknown as ReturnType<typeof usePassflow>);
  bankLock.listKeys.mockImplementation(async () => [desk]);
  setUpgrade(true);
});

describe('useBankLockKeys', () => {
  it('REQ-7 REQ-8 reads once on mount and shows the keys after loading', async () => {
    const pending = deferred<(typeof desk)[]>();
    bankLock.listKeys.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useBankLockKeys());

    expect(result.current.phase.kind).toBe('loading');
    await act(async () => pending.resolve([desk, travel]));

    expect(result.current.phase.kind).toBe('ready');
    expect(result.current.keys).toEqual([desk, travel]);
    expect(bankLock.listKeys).toHaveBeenCalledTimes(1);
  });

  it('REQ-8 REQ-10 reports a failed load and can reload to an empty list', async () => {
    bankLock.listKeys.mockRejectedValueOnce(refusal(notConfigured, 501)).mockResolvedValueOnce([]);
    const { result } = renderHook(() => useBankLockKeys());
    await waitFor(() =>
      expect(result.current.phase).toMatchObject({ kind: 'load_failed', failure: { kind: 'not_configured' } }),
    );

    act(() => result.current.reload());

    await waitFor(() => expect(result.current.phase.kind).toBe('ready'));
    expect(result.current.keys).toEqual([]);
    expect(bankLock.listKeys).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['  Travel key  ', 'Travel key'],
    ['   ', undefined],
    [undefined, undefined],
  ] as const)('REQ-8 REQ-9 add name %s is normalized and the resulting key is named', async (name, expected) => {
    const pending = deferred<typeof travel>();
    const result = await ready();
    bankLock.addKey.mockReturnValueOnce(pending.promise);
    act(() => result.current.askAdd());
    let adding!: Promise<void>;

    act(() => {
      adding = result.current.add(name);
    });
    expect(result.current.phase.kind).toBe('adding');
    await act(async () => {
      pending.resolve(travel);
      await adding;
    });

    expect(bankLock.addKey).toHaveBeenCalledTimes(1);
    expect(bankLock.addKey.mock.calls[0]?.[0]).toBe(expected);
    expect(result.current.keys.map((key) => key.id).sort()).toEqual([desk.id, travel.id].sort());
    expect(result.current.phase).toEqual({ kind: 'added', name: 'Travel key' });
    act(() => result.current.back());
    expect(result.current.phase).toEqual({ kind: 'ready' });
    // A second key starts with an empty name.
    act(() => result.current.askAdd());
    expect(result.current.phase).toEqual({ kind: 'naming', name: '' });
  });

  it('asks for a name before an add, and Cancel drops it and sends nothing', async () => {
    const result = await ready();

    act(() => result.current.askAdd());
    expect(result.current.phase).toEqual({ kind: 'naming', name: '' });
    act(() => result.current.back());

    expect(result.current.phase).toEqual({ kind: 'ready' });
    expect(bankLock.addKey).not.toHaveBeenCalled();
  });

  it('keeps the name as typed and the reason when the browser closes the key prompt', async () => {
    const result = await ready();
    bankLock.addKey.mockRejectedValueOnce(Object.assign(new Error('Closed'), { name: 'NotAllowedError' }));

    await act(() => result.current.add(' Travel key '));

    expect(result.current.phase).toEqual({ kind: 'naming', name: ' Travel key ', failure: { kind: 'ceremony' } });
    expect(result.current.keys).toEqual([desk]);
  });

  it('REQ-8 REQ-9 Back does not remove; confirmed removal deletes one key without another list read', async () => {
    const result = await ready();

    act(() => result.current.askRemove(desk.id));
    expect(result.current.phase).toMatchObject({ kind: 'confirm_remove', keyId: desk.id, busy: false });
    act(() => result.current.back());
    expect(result.current.phase.kind).toBe('ready');
    expect(bankLock.deleteKey).not.toHaveBeenCalled();

    const pending = deferred<void>();
    bankLock.deleteKey.mockReturnValueOnce(pending.promise);
    act(() => result.current.askRemove(desk.id));
    let deleting!: Promise<void>;
    act(() => {
      deleting = result.current.confirmRemove();
    });
    expect(result.current.phase).toMatchObject({ kind: 'confirm_remove', keyId: desk.id, busy: true });
    await act(async () => {
      pending.resolve(undefined);
      await deleting;
    });

    expect(result.current.phase).toEqual({ kind: 'ready' });
    expect(result.current.keys).toEqual([]);
    expect(bankLock.deleteKey.mock.calls).toEqual([[desk.id]]);
    expect(bankLock.listKeys).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['origin', origin, 400, 'origin'],
    ['an invalid key', 'error.banklock.key.invalid', 400, 'error'],
    ['an unconfigured server', notConfigured, 501, 'not_configured'],
  ] as const)('REQ-10 REQ-11 REQ-12 classifies add refusal from %s', async (_description, id, status, kind) => {
    const result = await ready();
    bankLock.addKey.mockRejectedValueOnce(refusal(id, status));

    await act(() => result.current.add());

    expect(result.current.keys).toEqual([desk]);
    if (kind === 'origin') {
      expect(result.current.phase.kind).toBe('origin');
      act(() => result.current.back());
      expect(result.current.phase.kind).toBe('ready');
    } else {
      expect(result.current.phase).toMatchObject({ failure: { kind } });
      if (kind === 'error') expect(result.current.phase.kind).toBe('naming');
    }
    expect(bankLock.addKey).toHaveBeenCalledTimes(1);
  });

  it('REQ-12 keeps the question and the keys when a confirmed removal fails, and a new try drops the reason', async () => {
    const result = await ready();
    bankLock.deleteKey.mockRejectedValueOnce(refusal('error.banklock.key.missing', 404));
    act(() => result.current.askRemove(desk.id));

    await act(() => result.current.confirmRemove());

    expect(result.current.phase).toMatchObject({
      kind: 'confirm_remove',
      keyId: desk.id,
      busy: false,
      failure: { kind: 'error', status: 404 },
    });
    expect(result.current.keys).toEqual([desk]);
    expect(bankLock.listKeys).toHaveBeenCalledTimes(1);

    const pending = deferred<void>();
    bankLock.deleteKey.mockReturnValueOnce(pending.promise);
    let deleting!: Promise<void>;
    act(() => {
      deleting = result.current.confirmRemove();
    });
    expect(result.current.phase).toEqual({ kind: 'confirm_remove', keyId: desk.id, busy: true });
    await act(async () => {
      pending.resolve(undefined);
      await deleting;
    });
    expect(result.current.phase).toEqual({ kind: 'ready' });
  });

  // What `elevate` answered decides the fallback: an `unavailable` error or the inert `idle` answer means no step-up
  // can run in this app, so the add reports `step_up_elsewhere`; `null` (the user closed the dialog) reports nothing.
  // `enabled` is not read: `closed-while-disabled` answers `null` with the flag off and still shows nothing.
  const answers = {
    success: () => elevated('success'),
    cancelled: () => null,
    'closed-while-disabled': () => null,
    failed: () => elevated('error'),
    unavailable: () => ({ status: 'error', kind: 'unavailable' }),
    idle: () => ({ status: 'idle' }),
  } as const;
  const elsewhere = new Set<keyof typeof answers>(['unavailable', 'idle']);

  it.each(Object.keys(answers) as (keyof typeof answers)[])(
    'REQ-16 REQ-17 REQ-18 adding after a challenge: %s',
    async (outcome) => {
      setUpgrade(outcome !== 'closed-while-disabled');
      const result = await ready();
      bankLock.addKey.mockRejectedValueOnce(challengeError(keyBlocked, 403, { maxAge: 600 })).mockResolvedValueOnce(travel);
      elevate.mockResolvedValue(answers[outcome]());

      await act(() => result.current.add('  Travel key  '));

      expect(bankLock.addKey.mock.calls).toEqual(outcome === 'success' ? [['Travel key'], ['Travel key']] : [['Travel key']]);
      expect(bankLock.listKeys).toHaveBeenCalledTimes(1);
      const { phase, keys } = result.current;
      if (outcome === 'success') {
        expect(keys.map(({ id }) => id).sort()).toEqual([desk.id, travel.id].sort());
        expect(phase).toEqual({ kind: 'added', name: 'Travel key' });
      } else {
        expect(keys).toEqual([desk]);
        expect(phase).toEqual({
          kind: 'naming',
          name: '  Travel key  ',
          failure: elsewhere.has(outcome) ? { kind: 'step_up_elsewhere' } : undefined,
        });
      }
    },
  );
});
