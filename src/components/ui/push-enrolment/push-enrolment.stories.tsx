import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { pushEnrolmentErrors } from '@/push/messages/enrolment';
import { PushEnrolmentView } from './push-enrolment';

const onTurnOn = fn();
const onRetry = fn();
const onConfirm = fn();
const onTurnOnAgain = fn();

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
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent("This browser can't receive sign-in requests.");
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

/** The app has no push key: approvals are off for it. */
export const Unavailable: Story = {
  args: { state: { kind: 'unavailable' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      "Sign-in approvals aren't turned on for this app.",
    );
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

/** Ready to turn on. */
export const Idle: Story = {
  args: { state: { kind: 'idle', onTurnOn } },
  play: async ({ canvasElement }) => {
    await heading(canvasElement);
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Turn on' }));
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

/** Notifications are blocked for the site. */
export const PermissionDenied: Story = {
  args: { state: { kind: 'permission-denied', onRetry } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Notifications are blocked for this site.');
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

/** This browser has a push subscription. Turning on again replaces it, for a browser the server no longer knows. */
export const Enrolled: Story = {
  args: { state: { kind: 'enrolled', onTurnOnAgain } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('This browser gets sign-in requests.');
    await userEvent.click(canvas.getByRole('button', { name: 'Turn on again' }));
    await expect(onTurnOnAgain).toHaveBeenCalledTimes(1);
  },
};

/** Approvals are on in ten browsers already. */
export const DeviceLimit: Story = {
  args: { state: { kind: 'device-limit' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Sign-in approvals are on in 10 browsers');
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
