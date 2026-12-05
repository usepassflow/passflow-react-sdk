import { PassflowError, type TwoFactorTrustedDevice } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTrustedDevices } from '../use-trusted-devices';

vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

const notFound = () =>
  new PassflowError({ id: 'error.2fa.trusted_device.not_found', message: 'not found', status: 404, location: '', time: '' });

const device = (id: string, current = false): TwoFactorTrustedDevice => ({
  id,
  user_agent: 'Mozilla/5.0',
  created_at: '2026-10-01T00:00:00Z',
  expires_at: '2026-11-01T00:00:00Z',
  current,
});

describe('useTrustedDevices', () => {
  const mockPassflow = {
    getTrustedDevices: vi.fn(),
    revokeTrustedDevice: vi.fn(),
    removeTrustedDevicePush: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usePassflow).mockReturnValue(mockPassflow as unknown as ReturnType<typeof usePassflow>);
  });

  it('lists the trusted devices on mount', async () => {
    mockPassflow.getTrustedDevices.mockResolvedValue([device('d1', true), device('d2')]);
    const { result } = renderHook(() => useTrustedDevices());

    await waitFor(() => expect(result.current.data.map((d) => d.id)).toEqual(['d1', 'd2']));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(false);
  });

  it('revokes a device and drops it from the list', async () => {
    mockPassflow.getTrustedDevices.mockResolvedValue([device('d1', true), device('d2')]);
    mockPassflow.revokeTrustedDevice.mockResolvedValue(undefined);
    const { result } = renderHook(() => useTrustedDevices());
    await waitFor(() => expect(result.current.data).toHaveLength(2));

    await act(async () => {
      expect(await result.current.revoke('d2')).toBe(true);
    });

    expect(mockPassflow.revokeTrustedDevice).toHaveBeenCalledWith('d2');
    expect(result.current.data.map((d) => d.id)).toEqual(['d1']);
    expect(mockPassflow.getTrustedDevices).toHaveBeenCalledTimes(1);
  });

  it('keeps the device and reports the error when revoking fails', async () => {
    mockPassflow.getTrustedDevices.mockResolvedValue([device('d1')]);
    mockPassflow.revokeTrustedDevice.mockRejectedValue(new Error('trusted device not found'));
    const { result } = renderHook(() => useTrustedDevices());
    await waitFor(() => expect(result.current.data).toHaveLength(1));

    await act(async () => {
      expect(await result.current.revoke('d1')).toBe(false);
    });

    expect(result.current.data.map((d) => d.id)).toEqual(['d1']);
    expect((result.current.revokeError as Error).message).toBe('trusted device not found');
    expect(result.current.isError).toBe(false);
    expect(result.current.revokingId).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it('reports a failed listing', async () => {
    mockPassflow.getTrustedDevices.mockRejectedValue(new Error('unauthorized'));
    const { result } = renderHook(() => useTrustedDevices());

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.errorMessage).toBe('unauthorized');
    expect(result.current.data).toEqual([]);
  });

  it('refetches on demand', async () => {
    mockPassflow.getTrustedDevices.mockResolvedValueOnce([device('d1')]).mockResolvedValueOnce([device('d1'), device('d3')]);
    const { result } = renderHook(() => useTrustedDevices());
    await waitFor(() => expect(result.current.data).toHaveLength(1));

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.data.map((d) => d.id)).toEqual(['d1', 'd3']);
  });

  describe('turning sign-in approvals off', () => {
    const pushOn = { registered_at: '2026-12-01T00:00:00Z' };

    it('drops push_approval from the device and keeps the device', async () => {
      mockPassflow.getTrustedDevices.mockResolvedValue([{ ...device('d1'), push_approval: pushOn }, device('d2')]);
      mockPassflow.removeTrustedDevicePush.mockResolvedValue(undefined);
      const { result } = renderHook(() => useTrustedDevices());
      await waitFor(() => expect(result.current.data).toHaveLength(2));

      await act(async () => {
        expect(await result.current.turnOffPush('d1')).toBe(true);
      });

      expect(mockPassflow.removeTrustedDevicePush).toHaveBeenCalledWith('d1');
      expect(mockPassflow.revokeTrustedDevice).not.toHaveBeenCalled();
      expect(result.current.data.map((d) => [d.id, d.push_approval])).toEqual([
        ['d1', undefined],
        ['d2', undefined],
      ]);
      expect(result.current.turningOffPushId).toBeNull();
      expect(result.current.revokeError).toBeNull();
    });

    it('keeps approvals on and reports the error when the server refuses', async () => {
      mockPassflow.getTrustedDevices.mockResolvedValue([{ ...device('d1'), push_approval: pushOn }]);
      mockPassflow.removeTrustedDevicePush.mockRejectedValue(notFound());
      const { result } = renderHook(() => useTrustedDevices());
      await waitFor(() => expect(result.current.data).toHaveLength(1));

      await act(async () => {
        expect(await result.current.turnOffPush('d1')).toBe(false);
      });

      expect(result.current.data[0].push_approval).toEqual(pushOn);
      expect(result.current.revokeError).toBeInstanceOf(PassflowError);
      expect(result.current.turningOffPushId).toBeNull();
    });
  });

  describe('revoke and revoke all (REQ-TD-3, REQ-TD-4)', () => {
    const held = () => {
      let resolve!: () => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };

    it('keeps isLoading false and marks the row being revoked while a revoke is in flight', async () => {
      mockPassflow.getTrustedDevices.mockResolvedValue([device('d1', true), device('d2')]);
      const gate = held();
      mockPassflow.revokeTrustedDevice.mockReturnValue(gate.promise);
      const { result } = renderHook(() => useTrustedDevices());
      await waitFor(() => expect(result.current.data).toHaveLength(2));
      expect(result.current.revokingId).toBeNull();

      let pending!: Promise<boolean>;
      act(() => {
        pending = result.current.revoke('d2');
      });

      await waitFor(() => expect(result.current.revokingId).toBe('d2'));
      expect(result.current.isLoading).toBe(false);
      expect(result.current.data).toHaveLength(2);

      await act(async () => {
        gate.resolve();
        expect(await pending).toBe(true);
      });
      expect(result.current.revokingId).toBeNull();
      expect(result.current.isLoading).toBe(false);
      expect(result.current.data.map((d) => d.id)).toEqual(['d1']);
    });

    it('clears the previous revoke error when a new revoke starts', async () => {
      mockPassflow.getTrustedDevices.mockResolvedValue([device('d1'), device('d2')]);
      mockPassflow.revokeTrustedDevice.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined);
      const { result } = renderHook(() => useTrustedDevices());
      await waitFor(() => expect(result.current.data).toHaveLength(2));

      await act(async () => {
        await result.current.revoke('d1');
      });
      expect(result.current.revokeError).not.toBeNull();

      await act(async () => {
        expect(await result.current.revoke('d2')).toBe(true);
      });
      expect(result.current.revokeError).toBeNull();
      expect(result.current.isError).toBe(false);
    });

    it('revokes every device one after another', async () => {
      mockPassflow.getTrustedDevices
        .mockResolvedValueOnce([device('d1', true), device('d2'), device('d3')])
        .mockResolvedValueOnce([]);
      mockPassflow.revokeTrustedDevice.mockResolvedValue(undefined);
      const { result } = renderHook(() => useTrustedDevices());
      await waitFor(() => expect(result.current.data).toHaveLength(3));

      await act(async () => {
        expect(await result.current.revokeAll()).toBe(true);
      });

      expect(mockPassflow.revokeTrustedDevice.mock.calls.map(([id]) => id)).toEqual(['d1', 'd2', 'd3']);
      expect(result.current.data).toEqual([]);
      expect(result.current.revokeError).toBeNull();
      expect(result.current.revokingId).toBeNull();
      expect(result.current.isLoading).toBe(false);
      expect(result.current.revokeAllResult).toEqual({ revoked: 3, total: 3 });
    });

    it('waits for each revoke before the next and marks "all" while running', async () => {
      mockPassflow.getTrustedDevices.mockResolvedValueOnce([device('d1'), device('d2')]).mockResolvedValueOnce([]);
      const first = held();
      mockPassflow.revokeTrustedDevice.mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined);
      const { result } = renderHook(() => useTrustedDevices());
      await waitFor(() => expect(result.current.data).toHaveLength(2));

      let pending!: Promise<boolean>;
      act(() => {
        pending = result.current.revokeAll();
      });

      await waitFor(() => expect(result.current.revokingId).toBe('all'));
      expect(result.current.isLoading).toBe(false);
      expect(mockPassflow.revokeTrustedDevice).toHaveBeenCalledTimes(1);

      await act(async () => {
        first.resolve();
        expect(await pending).toBe(true);
      });
      expect(mockPassflow.revokeTrustedDevice).toHaveBeenCalledTimes(2);
      expect(result.current.revokingId).toBeNull();
    });

    it('stops at the first failure, keeps the rest and reports how many were revoked', async () => {
      mockPassflow.getTrustedDevices
        .mockResolvedValueOnce([device('d1', true), device('d2'), device('d3')])
        .mockResolvedValueOnce([device('d2'), device('d3')]);
      const failure = new Error('server error');
      mockPassflow.revokeTrustedDevice.mockResolvedValueOnce(undefined).mockRejectedValueOnce(failure);
      const { result } = renderHook(() => useTrustedDevices());
      await waitFor(() => expect(result.current.data).toHaveLength(3));

      await act(async () => {
        expect(await result.current.revokeAll()).toBe(false);
      });

      expect(mockPassflow.revokeTrustedDevice.mock.calls.map(([id]) => id)).toEqual(['d1', 'd2']);
      expect(result.current.data.map((d) => d.id)).toEqual(['d2', 'd3']);
      expect(result.current.revokeError).toBe(failure);
      expect(result.current.revokeAllResult).toEqual({ revoked: 1, total: 3 });
      expect(mockPassflow.getTrustedDevices).toHaveBeenCalledTimes(2);
      expect(result.current.isError).toBe(false);
      expect(result.current.revokingId).toBeNull();
      expect(result.current.isLoading).toBe(false);
    });

    it('counts a device the server no longer knows (404) as revoked and carries on', async () => {
      mockPassflow.getTrustedDevices
        .mockResolvedValueOnce([device('d1'), device('d2'), device('d3')])
        .mockResolvedValueOnce([]);
      mockPassflow.revokeTrustedDevice
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(notFound())
        .mockResolvedValueOnce(undefined);
      const { result } = renderHook(() => useTrustedDevices());
      await waitFor(() => expect(result.current.data).toHaveLength(3));

      await act(async () => {
        expect(await result.current.revokeAll()).toBe(true);
      });

      expect(mockPassflow.revokeTrustedDevice.mock.calls.map(([id]) => id)).toEqual(['d1', 'd2', 'd3']);
      expect(result.current.data).toEqual([]);
      expect(result.current.revokeError).toBeNull();
      expect(result.current.revokeAllResult).toEqual({ revoked: 3, total: 3 });
    });

    it('reads the list again after revoke all, keeping the loop result', async () => {
      mockPassflow.getTrustedDevices
        .mockResolvedValueOnce([device('d1'), device('d2')])
        .mockResolvedValueOnce([device('d2'), device('d9')]);
      const failure = new Error('server error');
      mockPassflow.revokeTrustedDevice.mockResolvedValueOnce(undefined).mockRejectedValueOnce(failure);
      const { result } = renderHook(() => useTrustedDevices());
      await waitFor(() => expect(result.current.data).toHaveLength(2));

      await act(async () => {
        expect(await result.current.revokeAll()).toBe(false);
      });

      expect(mockPassflow.getTrustedDevices).toHaveBeenCalledTimes(2);
      expect(result.current.data.map((d) => d.id)).toEqual(['d2', 'd9']);
      expect(result.current.revokeError).toBe(failure);
      expect(result.current.revokeAllResult).toEqual({ revoked: 1, total: 2 });
      expect(result.current.isLoading).toBe(false);
    });

    it('still stops at a non-404 failure after a 404', async () => {
      mockPassflow.getTrustedDevices
        .mockResolvedValueOnce([device('d1'), device('d2'), device('d3')])
        .mockResolvedValueOnce([device('d2'), device('d3')]);
      const failure = new PassflowError({ id: 'error.internal', message: 'boom', status: 500, location: '', time: '' });
      mockPassflow.revokeTrustedDevice.mockRejectedValueOnce(notFound()).mockRejectedValueOnce(failure);
      const { result } = renderHook(() => useTrustedDevices());
      await waitFor(() => expect(result.current.data).toHaveLength(3));

      await act(async () => {
        expect(await result.current.revokeAll()).toBe(false);
      });

      expect(mockPassflow.revokeTrustedDevice).toHaveBeenCalledTimes(2);
      expect(result.current.revokeError).toBe(failure);
      expect(result.current.revokeAllResult).toEqual({ revoked: 1, total: 3 });
    });

    it('keeps the trusted flag the server sends on each device', async () => {
      mockPassflow.getTrustedDevices.mockResolvedValue([
        { ...device('d1'), trusted: true },
        { ...device('d2'), trusted: false },
      ]);
      const { result } = renderHook(() => useTrustedDevices());

      await waitFor(() => expect(result.current.data).toHaveLength(2));
      expect(result.current.data.map((d) => d.trusted)).toEqual([true, false]);
    });
  });
});
