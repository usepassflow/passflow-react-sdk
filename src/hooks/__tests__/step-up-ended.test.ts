import {
  UpgradeCancelledError,
  UpgradeInsufficientError,
  UpgradeSessionChangedError,
  UpgradeSignInRequiredError,
  UpgradeUnavailableError,
  UpgradeUnsatisfiableError,
} from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useJoinInvite } from '../use-join-invite';
import { usePassflow } from '../use-passflow';
import { useRecoveryCodesOffer } from '../use-recovery-codes-offer';
import { useSessions } from '../use-sessions';
import { useTenantMembers } from '../use-tenant-members';
import { useTrustedDevices } from '../use-trusted-devices';
import { useTwoFactorManage } from '../use-two-factor-manage';
import { useTwoFactorPreferredMethod } from '../use-two-factor-preferred-method';
import { useTwoFactorSetup } from '../use-two-factor-setup';
import { useUserPasskeys, useUserSecurityKeys } from '../use-user-passkeys';
import { useUserRecovery } from '../use-user-recovery';

vi.mock('../use-passflow', () => ({ usePassflow: vi.fn() }));
vi.mock('../use-app-settings', () => ({ useAppSettings: () => ({ appSettings: null }) }));

let failure: unknown;
const stop = async () => {
  throw failure;
};
const recoveryClient = { sendResetLink: stop, clearSecondFactors: stop, issueBypassCode: stop };

beforeEach(() => {
  vi.mocked(usePassflow).mockReturnValue({
    isAuthenticated: () => false,
    getMagicLinkSession: () => null,
    beginTwoFactorSetup: stop,
    confirmTwoFactorSetup: stop,
    disableTwoFactor: stop,
    regenerateTwoFactorRecoveryCodes: stop,
    twoFactor: { getRegisteredMethods: async () => [], issueRecoveryCodes: stop },
    getPreferredTwoFactorMethod: async () => null,
    setPreferredTwoFactorMethod: stop,
    clearPreferredTwoFactorMethod: stop,
    getUserPasskeys: async () => [],
    addUserPasskey: stop,
    renameUserPasskey: stop,
    deleteUserPasskey: stop,
    getUserSecurityKeys: async () => [],
    addUserSecurityKey: stop,
    renameUserSecurityKey: stop,
    deleteUserSecurityKey: stop,
    listSessions: async () => [],
    revokeSession: stop,
    signOutOtherSessions: stop,
    getTrustedDevices: async () => [{ id: 'device' }],
    revokeTrustedDevice: stop,
    removeTrustedDevicePush: stop,
    getInvitations: async () => ({ invites: [] }),
    requestInviteLink: stop,
    resendInvitation: stop,
    tenant: { getTenantDetails: async () => ({}) },
    joinInvitation: stop,
  } as unknown as ReturnType<typeof usePassflow>);
});

type Run = () => Promise<unknown>;
const actions: [string, () => { act: Run; error: unknown }][] = [
  ['begin two-factor setup', () => ((h) => ({ act: h.beginSetup, error: h.isError }))(useTwoFactorSetup())],
  ['confirm two-factor setup', () => ((h) => ({ act: () => h.confirmSetup('1'), error: h.isError }))(useTwoFactorSetup())],
  ['turn two-factor off', () => ((h) => ({ act: () => h.disable('1'), error: h.isError }))(useTwoFactorManage())],
  ['make new recovery codes', () => ((h) => ({ act: () => h.regenerateCodes('1'), error: h.isError }))(useTwoFactorManage())],
  ['show first recovery codes', () => ((h) => ({ act: h.showCodes, error: h.error }))(useRecoveryCodesOffer())],
  [
    'set the preferred method',
    () => ((h) => ({ act: () => h.setPreferred('totp'), error: h.saveError }))(useTwoFactorPreferredMethod()),
  ],
  ['clear the preferred method', () => ((h) => ({ act: h.clearPreferred, error: h.saveError }))(useTwoFactorPreferredMethod())],
  ['add a passkey', () => ((h) => ({ act: () => h.createUserPasskey(), error: h.failedAction }))(useUserPasskeys())],
  ['rename a passkey', () => ((h) => ({ act: () => h.editUserPasskey('a', 'b'), error: h.failedAction }))(useUserPasskeys())],
  ['remove a passkey', () => ((h) => ({ act: () => h.deleteUserPasskey('b'), error: h.failedAction }))(useUserPasskeys())],
  [
    'add a security key',
    () => ((h) => ({ act: () => h.createUserSecurityKey(), error: h.failedAction }))(useUserSecurityKeys()),
  ],
  ['end a session', () => ((h) => ({ act: () => h.revoke('a'), error: h.isError }))(useSessions())],
  ['end the other sessions', () => ((h) => ({ act: h.signOutOthers, error: h.isError }))(useSessions())],
  ['revoke a device', () => ((h) => ({ act: () => h.revoke('device'), error: h.revokeError }))(useTrustedDevices())],
  ['revoke every device', () => ((h) => ({ act: h.revokeAll, error: h.revokeError }))(useTrustedDevices())],
  [
    'turn off approvals of a device',
    () => ((h) => ({ act: () => h.turnOffPush('device'), error: h.revokeError }))(useTrustedDevices()),
  ],
  [
    'invite a member',
    () =>
      ((h) => ({ act: () => h.invite('a@example.com'), error: 'failure' in h.phase && h.phase.failure }))(
        useTenantMembers('t'),
      ),
  ],
  ['join a tenant', () => ((h) => ({ act: () => h.fetch('token'), error: h.isError }))(useJoinInvite())],
];

const press = async (useAction: () => { act: Run; error: unknown }) => {
  const { result } = renderHook(() => useAction());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  let answer: unknown;
  await act(async () => {
    answer = await result.current.act();
  });
  return { answer, error: result.current.error };
};

const endings: [string, unknown][] = [
  ['closed by the person', new UpgradeCancelledError()],
  ['a new login needed', new UpgradeSignInRequiredError()],
  ['unavailable', new UpgradeUnavailableError()],
  ['impossible for this account', new UpgradeUnsatisfiableError()],
  ['not enough', new UpgradeInsufficientError({}, {})],
  ['the session changed', new UpgradeSessionChangedError()],
];

it.each(actions)('%s: the end of a step-up is no error of the form, and nothing was done', async (_name, useAction) => {
  for (const [ending, error] of endings) {
    failure = error;
    const { answer, error: shown } = await press(useAction);
    expect(shown || null, ending).toBeNull();
    expect(answer || null, ending).toBeNull();
  }
});

it.each(actions)('%s: any other failure still shows', async (_name, useAction) => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  failure = new Error('Network Error');
  expect((await press(useAction)).error).toBeTruthy();
});

// No dialog opens there for a session that changed.
it.each(actions.filter(([name]) => ['begin two-factor setup', 'confirm two-factor setup', 'join a tenant'].includes(name)))(
  '%s: on the hosted login page a session that changed still shows',
  async (_name, useAction) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    Object.assign(usePassflow(), { hostedSession: {} });
    failure = new UpgradeSessionChangedError();
    expect((await press(useAction)).error).toBeTruthy();
    failure = new UpgradeCancelledError(failure);
    expect((await press(useAction)).error).toBeTruthy();
  },
);

it('a recovery action of an operator goes back to its question', async () => {
  failure = new UpgradeCancelledError();
  const { result } = renderHook(() => useUserRecovery({ userId: 'u', client: recoveryClient, appId: 'a' }));
  act(() => result.current.ask('clear'));
  await act(() => result.current.confirm());
  await waitFor(() => expect(result.current.phase).toEqual({ kind: 'confirm', action: 'clear' }));
});
