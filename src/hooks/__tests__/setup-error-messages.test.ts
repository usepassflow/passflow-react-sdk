import { PassflowError } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useForgotPassword } from '../use-forgot-password';
import { usePassflow } from '../use-passflow';
import { useSessions } from '../use-sessions';
import { useTrustedDevices } from '../use-trusted-devices';
import { useTwoFactorManage } from '../use-two-factor-manage';
import { useTwoFactorPreferredMethod } from '../use-two-factor-preferred-method';
import { useTwoFactorSetup } from '../use-two-factor-setup';
import { useTwoFactorStatus } from '../use-two-factor-status';
import { useUserPasskeys } from '../use-user-passkeys';

vi.mock('../use-passflow', () => ({ usePassflow: vi.fn() }));

const setupText = 'This service is not set up correctly. Contact its administrator.';

const refuse = async () => {
  throw new PassflowError({
    id: 'error.api.origin.not.allowed',
    message: 'Operator detail',
    status: 403,
    location: '',
    time: '',
  });
};

// Every request is refused: the page's origin is not on the app's list.
beforeEach(() => {
  vi.mocked(usePassflow).mockReturnValue({
    isAuthenticated: () => false,
    getMagicLinkSession: () => null,
    beginTwoFactorSetup: refuse,
    confirmTwoFactorSetup: refuse,
    disableTwoFactor: refuse,
    regenerateTwoFactorRecoveryCodes: refuse,
    getTwoFactorStatus: refuse,
    twoFactor: { getRegisteredMethods: refuse },
    getPreferredTwoFactorMethod: refuse,
    getUserPasskeys: refuse,
    sendPasswordResetEmail: refuse,
    listSessions: refuse,
    getTrustedDevices: refuse,
  } as unknown as ReturnType<typeof usePassflow>);
});

describe('a hook refused with a setup error reports the setup text', () => {
  it.each<[string, () => { isError: boolean; errorMessage: string }]>([
    ['useTwoFactorStatus', useTwoFactorStatus],
    ['useTwoFactorPreferredMethod', useTwoFactorPreferredMethod],
    ['useUserPasskeys', useUserPasskeys],
    ['useSessions', useSessions],
    ['useTrustedDevices', useTrustedDevices],
  ])('%s, on its first read', async (_name, useHook) => {
    const { result } = renderHook(() => useHook());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.errorMessage).toBe(setupText);
  });

  it.each<[string, () => { error: string; run: () => Promise<unknown> }]>([
    [
      'useTwoFactorSetup, begin',
      () => {
        const { error, beginSetup } = useTwoFactorSetup();
        return { error, run: beginSetup };
      },
    ],
    [
      'useTwoFactorSetup, confirm',
      () => {
        const { error, confirmSetup } = useTwoFactorSetup();
        return { error, run: () => confirmSetup('123456') };
      },
    ],
    [
      'useTwoFactorManage, disable',
      () => {
        const { error, disable } = useTwoFactorManage();
        return { error, run: () => disable('123456') };
      },
    ],
    [
      'useTwoFactorManage, new codes',
      () => {
        const { error, regenerateCodes } = useTwoFactorManage();
        return { error, run: () => regenerateCodes('123456') };
      },
    ],
    [
      'useForgotPassword',
      () => {
        const { error, fetch } = useForgotPassword();
        return { error, run: () => fetch({ email: 'user@example.com' }) };
      },
    ],
  ])('%s', async (_name, useHook) => {
    const { result } = renderHook(() => useHook());
    await act(async () => {
      await result.current.run();
    });
    expect(result.current.error).toBe(setupText);
  });
});
