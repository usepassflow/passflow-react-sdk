import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setupErrorMessage } from '@/utils/auth-error';
import { useLogout } from '../use-logout';

// Mock the usePassflow hook
vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

describe('useLogout', () => {
  const mockPassflow = {
    logOut: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (usePassflow as any).mockReturnValue(mockPassflow);
  });

  it('should successfully log out', async () => {
    mockPassflow.logOut.mockResolvedValue(undefined);

    const { result } = renderHook(() => useLogout());

    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(false);

    let logoutResult = false;

    await act(async () => {
      logoutResult = await result.current.fetch();
    });

    expect(logoutResult).toBe(true);
    expect(mockPassflow.logOut).toHaveBeenCalledTimes(1);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(false);
    expect(result.current.error).toBe('');
  });

  it('should handle logout error', async () => {
    const errorMessage = 'Failed to log out';
    mockPassflow.logOut.mockRejectedValue(new Error(errorMessage));

    const { result } = renderHook(() => useLogout());

    let logoutResult = true;

    await act(async () => {
      logoutResult = await result.current.fetch();
    });

    expect(logoutResult).toBe(false);
    expect(result.current.isError).toBe(true);
    expect(result.current.error).toBe(errorMessage);
    expect(result.current.isLoading).toBe(false);
  });

  it('shows the setup text for a setup error', async () => {
    mockPassflow.logOut.mockRejectedValue(
      Object.assign(new Error('origin not allowed'), { id: 'error.api.origin.not.allowed', status: 403 }),
    );
    const { result } = renderHook(() => useLogout());

    await act(async () => {
      await result.current.fetch();
    });

    expect(result.current.error).toBe(setupErrorMessage);
  });

  it('clears the last failure when the next call starts, and stays clear after it succeeds', async () => {
    mockPassflow.logOut.mockRejectedValueOnce(new Error('Failed to log out'));
    const { result } = renderHook(() => useLogout());
    await act(async () => {
      await result.current.fetch();
    });
    expect(result.current.isError).toBe(true);

    let finish: () => void = () => undefined;
    mockPassflow.logOut.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => {
      pending = result.current.fetch();
    });
    expect(result.current).toMatchObject({ isLoading: true, isError: false, error: '' });

    await act(async () => {
      finish();
      expect(await pending).toBe(true);
    });
    expect(result.current).toMatchObject({ isLoading: false, isError: false, error: '' });
  });

  it('should set loading state during logout', async () => {
    let resolveLogout: (value?: any) => void;
    const logoutPromise = new Promise((resolve) => {
      resolveLogout = resolve;
    });
    mockPassflow.logOut.mockReturnValue(logoutPromise);

    const { result } = renderHook(() => useLogout());

    let fetchPromise: Promise<boolean>;

    act(() => {
      fetchPromise = result.current.fetch();
    });

    // Should be loading
    await waitFor(() => {
      expect(result.current.isLoading).toBe(true);
    });

    // Resolve the logout
    act(() => {
      resolveLogout?.();
    });

    await act(async () => {
      await fetchPromise;
    });

    expect(result.current.isLoading).toBe(false);
  });

  it('should handle multiple logout calls', async () => {
    mockPassflow.logOut.mockResolvedValue(undefined);

    const { result } = renderHook(() => useLogout());

    await act(async () => {
      await result.current.fetch();
    });

    expect(mockPassflow.logOut).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.fetch();
    });

    expect(mockPassflow.logOut).toHaveBeenCalledTimes(2);
  });
});
