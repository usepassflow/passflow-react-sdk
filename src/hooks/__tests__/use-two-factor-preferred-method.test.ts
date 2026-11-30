import type { RegisteredTwoFactorMethod, TwoFactorMethod } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTwoFactorPreferredMethod } from '../use-two-factor-preferred-method';

vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

const registered = (method: TwoFactorMethod, id: string, preferred?: boolean): RegisteredTwoFactorMethod => ({
  id,
  method,
  ...(preferred === undefined ? {} : { preferred }),
});

describe('useTwoFactorPreferredMethod', () => {
  const mockPassflow = {
    twoFactor: {
      getRegisteredMethods: vi.fn(),
    },
    getPreferredTwoFactorMethod: vi.fn(),
    setPreferredTwoFactorMethod: vi.fn(),
    clearPreferredTwoFactorMethod: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usePassflow).mockReturnValue(mockPassflow as unknown as ReturnType<typeof usePassflow>);
    mockPassflow.twoFactor.getRegisteredMethods.mockResolvedValue([registered('totp', 'm1'), registered('email_otp', 'm2')]);
    mockPassflow.getPreferredTwoFactorMethod.mockResolvedValue(null);
  });

  it('REQ-2 lists one entry per discovered method, in discovery order', async () => {
    mockPassflow.twoFactor.getRegisteredMethods.mockResolvedValue([
      registered('passkey', 'p1'),
      registered('totp', 't1'),
      registered('passkey', 'p2'),
      registered('email_otp', 'e1'),
      registered('totp', 't2'),
    ]);
    const { result } = renderHook(() => useTwoFactorPreferredMethod());

    await waitFor(() => expect(result.current.methods).toEqual(['passkey', 'totp', 'email_otp']));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(false);
  });

  it('REQ-2 reports loading while the first read runs', async () => {
    const { result } = renderHook(() => useTwoFactorPreferredMethod());

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.methods).toEqual(['totp', 'email_otp']);
  });

  it('REQ-2 takes the preference from the preferred-method read', async () => {
    mockPassflow.twoFactor.getRegisteredMethods.mockResolvedValue([registered('totp', 'm1'), registered('email_otp', 'm2')]);
    mockPassflow.getPreferredTwoFactorMethod.mockResolvedValue('email_otp');
    const { result } = renderHook(() => useTwoFactorPreferredMethod());

    await waitFor(() => expect(result.current.preferred).toBe('email_otp'));
    expect(result.current.methods).toEqual(['totp', 'email_otp']);
  });

  it('REQ-2 has no preference when none is stored', async () => {
    const { result } = renderHook(() => useTwoFactorPreferredMethod());

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.preferred).toBeNull();
    expect(result.current.saveError).toBeNull();
  });

  it('REQ-2 stores a preference and shows the method the server answered with', async () => {
    mockPassflow.setPreferredTwoFactorMethod.mockResolvedValue('email_otp');
    const { result } = renderHook(() => useTwoFactorPreferredMethod());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      expect(await result.current.setPreferred('email_otp')).toBe(true);
    });

    expect(mockPassflow.setPreferredTwoFactorMethod).toHaveBeenCalledWith('email_otp');
    expect(result.current.preferred).toBe('email_otp');
    expect(result.current.isSaving).toBe(false);
    expect(result.current.saveError).toBeNull();
    expect(result.current.isError).toBe(false);
  });

  it('REQ-2 shows the resolved method even when it is not the one that was sent', async () => {
    mockPassflow.setPreferredTwoFactorMethod.mockResolvedValue('totp');
    const { result } = renderHook(() => useTwoFactorPreferredMethod());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.setPreferred('email_otp');
    });

    expect(result.current.preferred).toBe('totp');
  });

  it('REQ-2 clears the preference to null', async () => {
    mockPassflow.getPreferredTwoFactorMethod.mockResolvedValue('totp');
    mockPassflow.clearPreferredTwoFactorMethod.mockResolvedValue(undefined);
    const { result } = renderHook(() => useTwoFactorPreferredMethod());
    await waitFor(() => expect(result.current.preferred).toBe('totp'));

    await act(async () => {
      expect(await result.current.clearPreferred()).toBe(true);
    });

    expect(mockPassflow.clearPreferredTwoFactorMethod).toHaveBeenCalledTimes(1);
    expect(result.current.preferred).toBeNull();
    expect(result.current.saveError).toBeNull();
  });

  it('REQ-2 keeps the preference and exposes what a rejected set threw', async () => {
    const refusal = new Error('error.2fa.preferred_method.unavailable');
    mockPassflow.getPreferredTwoFactorMethod.mockResolvedValue('totp');
    mockPassflow.setPreferredTwoFactorMethod.mockRejectedValue(refusal);
    const { result } = renderHook(() => useTwoFactorPreferredMethod());
    await waitFor(() => expect(result.current.preferred).toBe('totp'));

    await act(async () => {
      expect(await result.current.setPreferred('email_otp')).toBe(false);
    });

    expect(result.current.preferred).toBe('totp');
    expect(result.current.saveError).toBe(refusal);
    expect(result.current.isError).toBe(false);
    expect(result.current.isSaving).toBe(false);
    expect(result.current.methods).toEqual(['totp', 'email_otp']);
  });

  it('REQ-2 keeps the preference and exposes what a rejected clear threw', async () => {
    const failure = new Error('network');
    mockPassflow.getPreferredTwoFactorMethod.mockResolvedValue('totp');
    mockPassflow.clearPreferredTwoFactorMethod.mockRejectedValue(failure);
    const { result } = renderHook(() => useTwoFactorPreferredMethod());
    await waitFor(() => expect(result.current.preferred).toBe('totp'));

    await act(async () => {
      expect(await result.current.clearPreferred()).toBe(false);
    });

    expect(result.current.preferred).toBe('totp');
    expect(result.current.saveError).toBe(failure);
    expect(result.current.isError).toBe(false);
  });

  it('REQ-2 drops the write error once the next write succeeds', async () => {
    mockPassflow.setPreferredTwoFactorMethod.mockRejectedValueOnce(new Error('refused')).mockResolvedValueOnce('totp');
    const { result } = renderHook(() => useTwoFactorPreferredMethod());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => {
      await result.current.setPreferred('email_otp');
    });
    expect(result.current.saveError).not.toBeNull();

    await act(async () => {
      expect(await result.current.setPreferred('totp')).toBe(true);
    });

    expect(result.current.saveError).toBeNull();
    expect(result.current.preferred).toBe('totp');
  });

  it('REQ-2 reports a failed preferred-method read', async () => {
    mockPassflow.getPreferredTwoFactorMethod.mockRejectedValue(new Error('unauthorized'));
    const { result } = renderHook(() => useTwoFactorPreferredMethod());

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.errorMessage).not.toBe('');
  });

  it('REQ-2 reports a failed discovery read', async () => {
    mockPassflow.twoFactor.getRegisteredMethods.mockRejectedValue(new Error('not found'));
    const { result } = renderHook(() => useTwoFactorPreferredMethod());

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.isLoading).toBe(false);
  });

  it('REQ-2 reads again on demand and recovers from a failed read', async () => {
    mockPassflow.getPreferredTwoFactorMethod.mockRejectedValueOnce(new Error('unauthorized')).mockResolvedValue('email_otp');
    const { result } = renderHook(() => useTwoFactorPreferredMethod());
    await waitFor(() => expect(result.current.isError).toBe(true));

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.isError).toBe(false);
    expect(result.current.preferred).toBe('email_otp');
    expect(result.current.methods).toEqual(['totp', 'email_otp']);
  });
});
