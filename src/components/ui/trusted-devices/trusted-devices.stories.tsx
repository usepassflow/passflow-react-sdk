import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  type TrustedDeviceRow,
  type TrustedDevicesConfirm,
  type TrustedDevicesState,
  TrustedDevicesView,
  type TrustedDevicesViewProps,
} from './trusted-devices';

type ReadyState = Extract<TrustedDevicesState, { kind: 'ready' }>;

const onRevoke = fn();
const onRevokeAll = fn();
const onRetry = fn();
const onConfirm = fn();
const onCancel = fn();
const onTurnOffPush = fn();

const devices: readonly TrustedDeviceRow[] = [
  { id: 'd1', name: 'Chrome', platform: 'macOS', lastSeen: 'Last seen Dec 3, 2026', trusted: true, current: true },
  { id: 'd2', name: 'Safari', platform: 'iOS', lastSeen: 'Last seen Nov 28, 2026', trusted: true },
  { id: 'd3', name: 'Firefox', platform: 'Windows', lastSeen: 'Last seen Oct 2, 2026', trusted: false },
];

const confirmOne: TrustedDevicesConfirm = {
  target: 'd2',
  message: 'Revoke Safari on iOS? Its next sign-in asks for your second factor again.',
  confirmLabel: 'Revoke',
  cancelLabel: 'Cancel',
  onConfirm,
  onCancel,
};

const confirmAll: TrustedDevicesConfirm = {
  target: 'all',
  message: 'Revoke every device? Each one asks for your second factor at its next sign-in.',
  confirmLabel: 'Revoke all',
  cancelLabel: 'Cancel',
  onConfirm,
  onCancel,
};

const title = 'Trusted devices';

/** Every state shows the heading. */
const expectHeading = async (canvasElement: HTMLElement) => {
  await expect(within(canvasElement).getByRole('heading', { level: 2, name: title })).toBeVisible();
};

const ready = (overrides: Partial<ReadyState> = {}): TrustedDevicesViewProps => ({
  title,
  state: {
    kind: 'ready',
    label: 'Trusted devices',
    devices,
    labels: {
      trusted: 'Trusted',
      notTrusted: 'Not trusted',
      current: 'This device',
      revoke: 'Revoke',
      revokeAll: 'Revoke all',
    },
    onRevoke,
    onRevokeAll,
    ...overrides,
  },
});

const meta = {
  title: 'Components/TrustedDevices',
  component: TrustedDevicesView,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  beforeEach: () => {
    for (const mock of [onRevoke, onRevokeAll, onRetry, onConfirm, onCancel, onTurnOffPush]) mock.mockClear();
  },
} satisfies Meta<typeof TrustedDevicesView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The list is being read. */
export const Loading: Story = {
  args: { title, state: { kind: 'loading', message: 'Loading your trusted devices...' } },
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Loading your trusted devices...');
  },
};

/** No device is trusted. */
export const Empty: Story = {
  args: { title, state: { kind: 'empty', message: 'No device is trusted to skip the second factor.' } },
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('No device is trusted to skip the second factor.');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** Three devices: this one, another trusted one and one that is no longer trusted. Revoke asks for confirmation. */
export const List: Story = {
  args: ready(),
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    const canvas = within(canvasElement);
    const list = canvas.getByRole('list', { name: 'Trusted devices' });
    await expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    await expect(within(list).getByText('This device')).toBeVisible();
    await expect(within(list).getByText('Not trusted')).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: 'Revoke Safari, iOS' }));
    await expect(onRevoke).toHaveBeenCalledTimes(1);
    await expect(onRevoke).toHaveBeenLastCalledWith('d2');

    await userEvent.click(canvas.getByRole('button', { name: 'Revoke all' }));
    await expect(onRevokeAll).toHaveBeenCalledTimes(1);
  },
};

/** One device is being revoked after its confirmation: its confirm button spins, every other action is disabled. */
export const Busy: Story = {
  args: ready({ busy: 'd2', confirm: confirmOne }),
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    const canvas = within(canvasElement);
    const group = canvas.getByRole('group', { name: confirmOne.message });
    const confirm = within(group).getByRole('button', { name: 'Revoke' });
    await expect(confirm).toHaveAttribute('aria-busy', 'true');
    await expect(within(group).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Revoke Chrome, macOS' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Revoke all' })).toBeDisabled();

    await userEvent.click(confirm);
    await expect(onConfirm).not.toHaveBeenCalled();
  },
};

/** The list could not be read: the message and a way to try again. */
// biome-ignore lint/suspicious/noShadowRestrictedNames: the export name is the story id `--error`.
export const Error: Story = {
  args: {
    title,
    state: {
      kind: 'failed',
      message: 'We could not load your trusted devices. Try again.',
      retryLabel: 'Try again',
      onRetry,
    },
  },
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('We could not load your trusted devices. Try again.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

/** A revoke failed: the devices stay listed and the reason sits under the list. */
export const RevokeError: Story = {
  args: ready({
    devices: devices.slice(1),
    error: 'Revoked 1 of 3 devices. The rest could not be revoked. Try again.',
  }),
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'Revoked 1 of 3 devices. The rest could not be revoked. Try again.',
    );
    await expect(canvas.getAllByRole('listitem')).toHaveLength(2);
    await expect(canvas.getByRole('button', { name: 'Revoke all' })).toBeEnabled();
  },
};

/** Revoking one device waits for confirmation under its row; focus is on the confirm button. */
export const ConfirmOne: Story = {
  args: ready({ confirm: confirmOne }),
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    const canvas = within(canvasElement);
    const row = canvas.getByTestId('trusted-device-d2');
    const group = within(row).getByRole('group', { name: confirmOne.message });
    const confirm = within(group).getByRole('button', { name: 'Revoke' });
    await expect(confirm).toHaveFocus();
    await expect(canvas.getByRole('button', { name: 'Revoke all' })).toBeDisabled();

    await userEvent.click(within(group).getByRole('button', { name: 'Cancel' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
    await userEvent.click(confirm);
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/** Revoking every device waits for confirmation under the list, in place of the revoke-all button. */
export const ConfirmAll: Story = {
  args: ready({ confirm: confirmAll }),
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    const canvas = within(canvasElement);
    const group = canvas.getByRole('group', { name: confirmAll.message });
    const confirm = within(group).getByRole('button', { name: 'Revoke all' });
    await expect(confirm).toHaveFocus();
    for (const device of devices) {
      await expect(canvas.getByRole('button', { name: `Revoke ${device.name}, ${device.platform}` })).toBeDisabled();
    }

    await userEvent.click(confirm);
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

const pushDevices: readonly TrustedDeviceRow[] = devices.map((device) =>
  device.id === 'd3' ? device : { ...device, pushApproval: true },
);

const push = { badge: 'Sign-in approvals', turnOff: 'Turn off sign-in approvals', onTurnOff: onTurnOffPush };

const confirmPush: TrustedDevicesConfirm = {
  target: 'd2',
  action: 'push',
  message: 'Turn off sign-in approvals on Safari on iOS? Only that browser can turn them on again.',
  confirmLabel: 'Turn off',
  cancelLabel: 'Cancel',
  onConfirm,
  onCancel,
};

/**
 * Two devices get sign-in approvals and show a badge. Only the other device has the action: this browser turns
 * approvals off from the sign-in approvals card. The action asks for confirmation.
 */
export const PushApprovals: Story = {
  args: ready({ devices: pushDevices, push }),
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText('Sign-in approvals')).toHaveLength(2);
    await expect(within(canvas.getByTestId('trusted-device-d3')).queryByText('Sign-in approvals')).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Turn off sign-in approvals Chrome, macOS' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Turn off sign-in approvals Firefox, Windows' })).toBeNull();

    await userEvent.click(canvas.getByRole('button', { name: 'Turn off sign-in approvals Safari, iOS' }));
    await expect(onTurnOffPush).toHaveBeenCalledTimes(1);
    await expect(onTurnOffPush).toHaveBeenLastCalledWith('d2');
    await expect(onRevoke).not.toHaveBeenCalled();
  },
};

/** Turning approvals off waits for confirmation under the row; focus is on the confirm button. */
export const ConfirmPush: Story = {
  args: ready({ devices: pushDevices, push, confirm: confirmPush }),
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    const canvas = within(canvasElement);
    const group = within(canvas.getByTestId('trusted-device-d2')).getByRole('group', { name: confirmPush.message });
    const confirm = within(group).getByRole('button', { name: 'Turn off' });
    await expect(confirm).toHaveFocus();
    await expect(canvas.getByRole('button', { name: 'Turn off sign-in approvals Safari, iOS' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Revoke all' })).toBeDisabled();

    await userEvent.click(within(group).getByRole('button', { name: 'Cancel' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
    await userEvent.click(confirm);
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/** Approvals are being turned off after the confirmation: its confirm button spins, every other action is disabled. */
export const PushTurningOff: Story = {
  args: ready({ devices: pushDevices, push: { ...push, busy: 'd2' }, confirm: confirmPush }),
  play: async ({ canvasElement }) => {
    await expectHeading(canvasElement);
    const canvas = within(canvasElement);
    const group = canvas.getByRole('group', { name: confirmPush.message });
    await expect(within(group).getByRole('button', { name: 'Turn off' })).toHaveAttribute('aria-busy', 'true');
    await expect(within(group).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Turn off sign-in approvals Safari, iOS' })).toBeDisabled();
    for (const device of devices) {
      await expect(canvas.getByRole('button', { name: `Revoke ${device.name}, ${device.platform}` })).toBeDisabled();
    }
    await expect(canvas.getByRole('button', { name: 'Revoke all' })).toBeDisabled();
  },
};
