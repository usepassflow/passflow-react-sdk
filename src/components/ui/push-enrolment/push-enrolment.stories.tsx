import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { pushEnrolmentErrors, pushEnrolmentMessages } from '@/push/messages/enrolment';
import { LoginScreenShell } from '../login-screen/shell';
import { type PushEnrolmentBrowser, PushEnrolmentView } from './push-enrolment';

const onTurnOn = fn();
const onRetry = fn();
const onConfirm = fn();
const onTurnOnAgain = fn();
const onTurnOff = fn();

const browsers: readonly PushEnrolmentBrowser[] = [
  { id: 'd1', name: 'Chrome', platform: 'macOS', lastSeen: 'Last seen Dec 3, 2026' },
  { id: 'd2', name: 'Safari', platform: 'iOS', lastSeen: 'Last seen Nov 28, 2026' },
  { id: 'd3', name: 'Chrome', platform: 'macOS', lastSeen: 'Last seen Oct 2, 2026' },
];

const meta = {
  title: 'Components/PushEnrolment',
  component: PushEnrolmentView,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  beforeEach: () => {
    onTurnOn.mockClear();
    onRetry.mockClear();
    onConfirm.mockClear();
    onTurnOnAgain.mockClear();
    onTurnOff.mockClear();
  },
} satisfies Meta<typeof PushEnrolmentView>;

export default meta;
type Story = StoryObj<typeof meta>;

const heading = (canvasElement: HTMLElement) =>
  expect(within(canvasElement).getByRole('heading', { name: 'Sign-in approvals' })).toBeVisible();

/** Reading the browser's support, the app's setting and an existing subscription. */
export const Checking: Story = {
  args: { state: { kind: 'checking' } },
  play: async ({ canvasElement }) => {
    await heading(canvasElement);
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Checking this browser…');
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

/** The browser has no service workers, push or notifications. */
export const Unsupported: Story = {
  args: { state: { kind: 'unsupported' } },
  play: async ({ canvasElement }) => {
    await heading(canvasElement);
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      "This browser doesn't support sign-in approvals.",
    );
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

/** The app has no push key: approvals are off for it. */
export const Unavailable: Story = {
  args: { state: { kind: 'unavailable' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      "Sign-in approvals aren't set up. Contact customer support.",
    );
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

/** Ready to turn on. */
export const Idle: Story = {
  args: { state: { kind: 'idle', onTurnOn } },
  play: async ({ canvasElement }) => {
    await heading(canvasElement);
    await expect(within(canvasElement).getByText('Approve your sign-ins from this browser.')).toBeVisible();
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Turn on' }));
    await expect(onTurnOn).toHaveBeenCalledTimes(1);
  },
};

/** The browser's subscription was made through another app: the card says what turning on stops. */
export const IdleOtherApp: Story = {
  args: { state: { kind: 'idle', onTurnOn, replacesOtherApp: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(pushEnrolmentMessages.replacesOtherApp);
    await userEvent.click(canvas.getByRole('button', { name: 'Turn on' }));
    await expect(onTurnOn).toHaveBeenCalledTimes(1);
  },
};

/** Asking for permission, subscribing and registering. */
export const Working: Story = {
  args: { state: { kind: 'working' } },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Turning on…' });
    await expect(button).toHaveAttribute('aria-busy', 'true');
  },
};

/** The browser blocks notifications for the site. */
export const PermissionDenied: Story = {
  args: { state: { kind: 'permission-denied', onRetry } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(pushEnrolmentMessages.permissionDenied);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

/** The server wants a fresh second factor before it turns approvals on. */
export const StepUp: Story = {
  args: { state: { kind: 'step-up', onConfirm } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Confirm it's you to turn on sign-in approvals.")).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: "Confirm it's you" }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/**
 * Approvals are on in this browser. Setting up again registers it once more, for a browser the server no longer knows;
 * turning off ends this person's approvals on the server. Both are quiet actions: the state has no primary one.
 */
export const Enrolled: Story = {
  args: { state: { kind: 'enrolled', onTurnOnAgain, onTurnOff } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Sign-in approvals are on in this browser.');
    await userEvent.click(canvas.getByRole('button', { name: 'Set up again' }));
    await expect(onTurnOnAgain).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Turn off' }));
    await expect(onTurnOff).toHaveBeenCalledTimes(1);
  },
};

/** Turning approvals off in this browser: its button spins and setting up again waits. */
export const TurningOff: Story = {
  args: { state: { kind: 'enrolled', onTurnOnAgain, onTurnOff, turningOff: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Turning off…' })).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: 'Set up again' })).toBeDisabled();
  },
};

/** Turning approvals off failed: approvals are still on in this browser, and both actions stay. */
export const TurnOffError: Story = {
  args: { state: { kind: 'enrolled', onTurnOnAgain, onTurnOff, error: pushEnrolmentErrors.turnOffFailed } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(pushEnrolmentErrors.turnOffFailed);
    await userEvent.click(canvas.getByRole('button', { name: 'Turn off' }));
    await expect(onTurnOff).toHaveBeenCalledTimes(1);
  },
};

/** Approvals are on in ten browsers already: each is listed with a link that turns them off there. */
export const DeviceLimit: Story = {
  args: { state: { kind: 'device-limit', browsers, onTurnOff } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'The sign-in approval screen already opens in 10 browsers, the most allowed. Turn off sign-in approvals in one of those browsers to use this one.',
    );
    const list = canvas.getByRole('list', { name: 'Browsers with sign-in approvals' });
    await expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    await expect(within(canvas.getByTestId('push-browser-d3')).getByText('macOS · Last seen Oct 2, 2026')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Turn off Safari, iOS, Last seen Nov 28, 2026' }));
    await expect(onTurnOff).toHaveBeenCalledTimes(1);
    await expect(onTurnOff).toHaveBeenLastCalledWith('d2');
  },
};

/** Turning approvals off in one listed browser: its link says so, without a spinner, and every link is disabled. */
export const DeviceLimitTurningOff: Story = {
  args: { state: { kind: 'device-limit', browsers, onTurnOff, turningOff: 'd2' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const turningOff = canvas.getByRole('button', { name: 'Turning off… Safari, iOS, Last seen Nov 28, 2026' });
    await expect(turningOff).toBeDisabled();
    await expect(turningOff).not.toHaveAttribute('aria-busy');
    await expect(canvas.getByRole('button', { name: 'Turn off Chrome, macOS, Last seen Dec 3, 2026' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Turn off Chrome, macOS, Last seen Oct 2, 2026' })).toBeDisabled();
  },
};

/** Turning approvals off in a listed browser failed: the list stays and says why. */
export const DeviceLimitTurnOffError: Story = {
  args: { state: { kind: 'device-limit', browsers, onTurnOff, error: pushEnrolmentErrors.turnOffFailed } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(pushEnrolmentErrors.turnOffFailed);
    await expect(canvas.getByRole('button', { name: 'Turn off Chrome, macOS, Last seen Dec 3, 2026' })).toBeEnabled();
  },
};

/** The limit is reached but the list of browsers could not be read: only the message shows. */
export const DeviceLimitNoList: Story = {
  args: { state: { kind: 'device-limit', browsers: [], onTurnOff } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'The sign-in approval screen already opens in 10 browsers, the most allowed.',
    );
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

/** A failure the user can try again. */
export const ErrorRetry: Story = {
  args: { state: { kind: 'error', message: pushEnrolmentErrors.failed, onRetry } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(pushEnrolmentErrors.failed);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

/** A failure trying again won't fix, such as a browser without an enrolled device key. */
export const ErrorNoRetry: Story = {
  args: { state: { kind: 'error', message: pushEnrolmentErrors.cannotEnrol } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(pushEnrolmentErrors.cannotEnrol);
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

/** The card of `PushEnrolment`, which draws the whole page: the page's title is the heading. */
export const Framed: Story = {
  args: { framed: true, state: { kind: 'idle', onTurnOn } },
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <LoginScreenShell title={pushEnrolmentMessages.heading}>
        <Story />
      </LoginScreenShell>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('heading')).toHaveLength(1);
    await expect(canvas.getByRole('heading', { level: 1, name: 'Sign-in approvals' })).toBeVisible();
    await expect(canvas.getByRole('region', { name: 'Sign-in approvals' })).toBeVisible();
  },
};
