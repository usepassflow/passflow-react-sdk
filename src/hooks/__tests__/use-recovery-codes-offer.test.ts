import { PassflowError, UpgradeCancelledError } from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRecoveryCodesOffer } from '../use-recovery-codes-offer';

vi.mock('../use-passflow', () => ({ usePassflow: vi.fn() }));
vi.mock('../use-app-settings', () => ({ useAppSettings: vi.fn() }));

import { useAppSettings } from '../use-app-settings';
import { usePassflow } from '../use-passflow';

const getTwoFactorStatus = vi.fn();
const issueRecoveryCodes = vi.fn();
const settings = (recovery?: { methods: string[] }) =>
  vi.mocked(useAppSettings).mockReturnValue({ appSettings: { recovery } } as unknown as ReturnType<typeof useAppSettings>);

beforeEach(() => {
  vi.resetAllMocks();
  const passflow = { getTwoFactorStatus, twoFactor: { issueRecoveryCodes } };
  vi.mocked(usePassflow).mockReturnValue(passflow as unknown as ReturnType<typeof usePassflow>);
  settings({ methods: ['recovery_code'] });
  getTwoFactorStatus.mockResolvedValue({ recovery_codes_remaining: 0 });
  issueRecoveryCodes.mockResolvedValue({ confirmed: true, recovery_codes: ['A', 'B'] });
});

const opened = async () => {
  const { result } = renderHook(() => useRecoveryCodesOffer());
  expect(result.current.phase).toBe('closed');
  await act(() => result.current.open());
  return result;
};

describe('useRecoveryCodesOffer', () => {
  it('offers the codes, shows them on request and forgets them at the end', async () => {
    const result = await opened();
    expect(result.current).toMatchObject({ phase: 'offer', codes: [] });
    expect(issueRecoveryCodes).not.toHaveBeenCalled();

    await act(() => result.current.showCodes());
    expect(result.current).toMatchObject({ phase: 'codes', codes: ['A', 'B'], busy: false, error: null });

    act(() => result.current.close());
    expect(result.current).toMatchObject({ phase: 'closed', codes: [] });
  });

  it('makes no offer to a person who has codes left: new ones would replace them', async () => {
    getTwoFactorStatus.mockResolvedValue({ recovery_codes_remaining: 3 });
    expect((await opened()).current.phase).toBe('closed');
  });

  it.each([undefined, { methods: ['email_code'] }])('makes no offer and asks nothing for the setting %j', async (recovery) => {
    settings(recovery);
    expect((await opened()).current.phase).toBe('closed');
    expect(getTwoFactorStatus).not.toHaveBeenCalled();
  });

  it('makes no offer when the codes left cannot be read', async () => {
    getTwoFactorStatus.mockRejectedValue(new Error('Network error'));
    expect((await opened()).current.phase).toBe('closed');
  });

  it('makes one set of codes for two presses at once, and another for a later press', async () => {
    const result = await opened();
    await act(() => Promise.all([result.current.showCodes(), result.current.showCodes()]));
    expect(issueRecoveryCodes).toHaveBeenCalledOnce();

    await act(() => result.current.showCodes());
    expect(issueRecoveryCodes).toHaveBeenCalledTimes(2);
  });

  it('stays on the offer without an error when the person closes the login prompt', async () => {
    issueRecoveryCodes.mockRejectedValue(new UpgradeCancelledError());
    const result = await opened();
    await act(() => result.current.showCodes());
    expect(result.current).toMatchObject({ phase: 'offer', error: null, busy: false });
  });

  it('shows a failure on the offer without its raw text, and the next try clears it', async () => {
    issueRecoveryCodes.mockRejectedValueOnce(
      new PassflowError({ id: 'error.unlisted', message: 'Raw server text', status: 500, location: '', time: '' }),
    );
    const result = await opened();
    await act(() => result.current.showCodes());
    expect(result.current).toMatchObject({ phase: 'offer', error: "We couldn't make your recovery codes. Try again later." });

    await act(() => result.current.showCodes());
    expect(result.current).toMatchObject({ phase: 'codes', error: null });
  });
});
