import type { TwoFactorSetupMagicLinkSession } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTwoFactorSetup } from '../use-two-factor-setup';

vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

const linkSession = (reset?: boolean): TwoFactorSetupMagicLinkSession => ({
  sessionToken: 'link-session-token',
  userId: 'user-1',
  scope: '2fa_setup',
  timestamp: 1,
  expiresAt: 2,
  ...(reset === undefined ? {} : { reset }),
});

describe('useTwoFactorSetup', () => {
  const mockPassflow = {
    isAuthenticated: vi.fn(),
    getMagicLinkSession: vi.fn(),
    getTwoFactorStatus: vi.fn(),
    beginTwoFactorSetup: vi.fn(),
    confirmTwoFactorSetup: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usePassflow).mockReturnValue(mockPassflow as unknown as ReturnType<typeof usePassflow>);
    mockPassflow.isAuthenticated.mockReturnValue(false);
    mockPassflow.getMagicLinkSession.mockReturnValue(null);
    mockPassflow.getTwoFactorStatus.mockResolvedValue({ enabled: true, recovery_codes_remaining: 8 });
  });

  it('REQ-3 a signed-in user on a reset link starts at setup and the status is never read', async () => {
    mockPassflow.isAuthenticated.mockReturnValue(true);
    mockPassflow.getMagicLinkSession.mockReturnValue(linkSession(true));
    const { result } = renderHook(() => useTwoFactorSetup());

    expect(result.current.step).toBe('idle');
    expect(result.current.isReplacement).toBe(true);
    // Give a status read, if one were started, the time to settle and move the step.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(result.current.step).toBe('idle');
    expect(result.current.isReplacement).toBe(true);
    expect(mockPassflow.getTwoFactorStatus).not.toHaveBeenCalled();
  });

  it('REQ-3 a signed-out user on a reset link starts at setup as a replacement', async () => {
    mockPassflow.getMagicLinkSession.mockReturnValue(linkSession(true));
    const { result } = renderHook(() => useTwoFactorSetup());
    await act(async () => {});

    expect(result.current.step).toBe('idle');
    expect(result.current.isReplacement).toBe(true);
    expect(mockPassflow.getTwoFactorStatus).not.toHaveBeenCalled();
  });

  it('REQ-3 a signed-in user with no link session still has the status checked', async () => {
    mockPassflow.isAuthenticated.mockReturnValue(true);
    const { result } = renderHook(() => useTwoFactorSetup());

    await waitFor(() => expect(mockPassflow.getTwoFactorStatus).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.step).toBe('enrolled'));
    expect(result.current.isReplacement).toBe(false);
  });

  it('REQ-3 a signed-in user on a first-setup link still has the status checked', async () => {
    mockPassflow.isAuthenticated.mockReturnValue(true);
    mockPassflow.getMagicLinkSession.mockReturnValue(linkSession(false));
    mockPassflow.getTwoFactorStatus.mockResolvedValue({ enabled: false, recovery_codes_remaining: 0 });
    const { result } = renderHook(() => useTwoFactorSetup());

    await waitFor(() => expect(mockPassflow.getTwoFactorStatus).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.step).toBe('idle'));
    expect(result.current.isReplacement).toBe(false);
  });

  it('REQ-3 a link session without the reset mark is not a replacement', async () => {
    mockPassflow.getMagicLinkSession.mockReturnValue(linkSession());
    const { result } = renderHook(() => useTwoFactorSetup());
    await act(async () => {});

    expect(result.current.isReplacement).toBe(false);
    expect(result.current.step).toBe('idle');
  });

  it('REQ-3 begin on a reset link runs only when asked and moves to the setup step', async () => {
    mockPassflow.isAuthenticated.mockReturnValue(true);
    mockPassflow.getMagicLinkSession.mockReturnValue(linkSession(true));
    mockPassflow.beginTwoFactorSetup.mockResolvedValue({ secret: 'SECRET', qr_code: '' });
    const { result } = renderHook(() => useTwoFactorSetup());
    await act(async () => {});
    expect(mockPassflow.beginTwoFactorSetup).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.beginSetup();
    });

    expect(mockPassflow.beginTwoFactorSetup).toHaveBeenCalledTimes(1);
    expect(result.current.step).toBe('setup');
    expect(result.current.isReplacement).toBe(true);
    expect(mockPassflow.getTwoFactorStatus).not.toHaveBeenCalled();
  });
});
