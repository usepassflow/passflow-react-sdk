import { type FC, useEffect, useState } from 'react';
import {
  type TrustedDeviceRow,
  type TrustedDevicesConfirm,
  type TrustedDevicesState,
  TrustedDevicesView,
} from '@/components/ui';
import { type TrustedDevice, type TrustedDevicesRevokeAllResult, useTrustedDevices } from '@/hooks';
import { serverErrorStatusFrom, twoFactorTryAgainMessage } from '@/utils/auth-error';
import { describeUserAgent } from '@/utils/describe-user-agent';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

const isNotFound = (error: unknown): boolean => serverErrorStatusFrom(error) === 404;

const toRow = (device: TrustedDevice): TrustedDeviceRow => {
  const { name, platform } = describeUserAgent(device.user_agent);
  return {
    id: device.id,
    name,
    platform,
    lastSeen: `Last seen ${dateFormat.format(new Date(device.last_used_at ?? device.created_at))}`,
    trusted: device.trusted,
    current: device.current,
    pushApproval: device.push_approval !== undefined,
  };
};

const revokeErrorMessage = (error: unknown, all: TrustedDevicesRevokeAllResult | null): string | null => {
  if (error === null) return null;
  if (all !== null) {
    return all.revoked > 0
      ? `Revoked ${all.revoked} of ${all.total} devices. The rest could not be revoked. Try again.`
      : twoFactorTryAgainMessage;
  }
  return isNotFound(error) ? 'This device was already removed.' : twoFactorTryAgainMessage;
};

export type TrustedDevicesProps = {
  /** The heading over the list. */
  title?: string;
  /** Called after the server revoked one device (its id) or every device (`'all'`). */
  onRevoke?: (id: string | 'all') => void;
};

/**
 * Lists the devices the signed-in user trusted to skip the second factor and
 * lets the user revoke one of them or all of them, each after a confirmation.
 * A device with sign-in approvals on can have only those turned off.
 */
export const TrustedDevices: FC<TrustedDevicesProps> = ({ title = 'Trusted devices', onRevoke }) => {
  const {
    data,
    refetch,
    revoke,
    revokeAll,
    turnOffPush,
    revokingId,
    turningOffPushId,
    revokeError,
    revokeAllResult,
    isLoading,
    isError,
  } = useTrustedDevices();
  const [confirming, setConfirming] = useState<string | 'all' | null>(null);

  // A device someone else already removed: say so and show the list as the server has it now.
  useEffect(() => {
    if (revokeAllResult === null && isNotFound(revokeError)) void refetch();
  }, [revokeError, revokeAllResult, refetch]);

  const run = async (target: string | 'all') => {
    const revoked = target === 'all' ? await revokeAll() : await revoke(target);
    setConfirming(null);
    if (revoked) onRevoke?.(target);
  };

  const confirmFor = (target: string | 'all'): TrustedDevicesConfirm => {
    const cancel = { cancelLabel: 'Cancel', onCancel: () => setConfirming(null), onConfirm: () => void run(target) };
    if (target === 'all') {
      return {
        target,
        message: 'Revoke every device? Each one asks for your second factor at its next sign-in.',
        confirmLabel: 'Revoke all',
        ...cancel,
      };
    }
    const device = data.find((d) => d.id === target);
    const { name, platform } = describeUserAgent(device?.user_agent);
    return {
      target,
      message: `Revoke ${name} on ${platform}? Its next sign-in asks for your second factor again.`,
      confirmLabel: 'Revoke',
      ...cancel,
    };
  };

  const state = ((): TrustedDevicesState => {
    if (isLoading) return { kind: 'loading', message: 'Loading your trusted devices...' };
    if (isError) {
      return {
        kind: 'failed',
        message: 'We could not load your trusted devices. Try again.',
        retryLabel: 'Try again',
        onRetry: () => void refetch(),
      };
    }
    const error = revokeErrorMessage(revokeError, revokeAllResult);
    if (data.length === 0 && error === null) {
      return { kind: 'empty', message: 'No device is trusted to skip the second factor.' };
    }
    return {
      kind: 'ready',
      label: 'Trusted devices',
      devices: data.map(toRow),
      labels: {
        trusted: 'Trusted',
        notTrusted: 'Not trusted',
        current: 'This device',
        revoke: 'Revoke',
        revokeAll: 'Revoke all',
      },
      busy: revokingId,
      confirm: confirming === null ? null : confirmFor(confirming),
      error,
      onRevoke: (id) => setConfirming(id),
      onRevokeAll: () => setConfirming('all'),
      push: {
        badge: 'Sign-in approvals',
        turnOff: 'Turn off sign-in approvals',
        onTurnOff: (id) => void turnOffPush(id),
        busy: turningOffPushId,
      },
    };
  })();

  return <TrustedDevicesView state={state} title={title} />;
};
