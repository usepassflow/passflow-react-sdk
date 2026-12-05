import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { type UserRecoveryActionKind, UserRecoveryView, type UserRecoveryViewProps } from './user-recovery';

const onAction = fn();
const onConfirm = fn();
const onCancel = fn();
const onDone = fn();
const onCopy = fn();
const onBack = fn();
const onRetry = fn();

const TITLE = 'Two-factor recovery';
const NOTE = "Confirm the user's identity first.";

const actions = (busy: UserRecoveryActionKind | null = null): UserRecoveryViewProps => ({
  title: TITLE,
  state: {
    kind: 'actions',
    label: 'Recovery actions',
    note: NOTE,
    busy,
    actions: [
      {
        action: 'reset_link',
        label: 'Email a reset link',
        description: 'Lets the user set up a new authenticator app. Works for 24 hours and removes their trusted devices.',
      },
      {
        action: 'clear',
        label: 'Reset two-factor',
        description:
          'Removes their authenticator app, recovery codes and trusted devices. They set up two-factor again at their next sign-in. Passkeys stay.',
      },
      {
        action: 'bypass_code',
        label: 'Create a one-time code',
        description: 'Lets the user sign in once without two-factor, within 15 minutes.',
      },
    ],
    onAction,
  },
});

const confirm = (
  message: string,
  warning: string,
  confirmLabel: string,
  options: { busy?: boolean; tone?: 'warning' | 'default' } = {},
): UserRecoveryViewProps => ({
  title: TITLE,
  state: {
    kind: 'confirm',
    message,
    warning,
    confirmLabel,
    cancelLabel: 'Cancel',
    busy: options.busy ?? false,
    tone: options.tone ?? 'default',
    onConfirm,
    onCancel,
  },
});

const RESET_MESSAGE = 'Reset two-factor for this user?';
const RESET_WARNING = 'This removes their authenticator app, recovery codes and trusted devices.';

const RESULT_MESSAGE = 'Recovery started for the user.';

const CODE = 'K7Q2-9XWD-4M8P';
const CODE_LABEL = 'One-time code';
const CODE_DETAIL = "It works once, until 10:15 AM. You won't see it again.";
const COPY_FAILED = "We couldn't copy the code. Select it and copy it.";

const codeState = (overrides: { copied?: boolean; copyError?: string | null } = {}): UserRecoveryViewProps => ({
  title: TITLE,
  state: {
    kind: 'code',
    message: 'Give this code to the user.',
    code: CODE,
    codeLabel: CODE_LABEL,
    detail: CODE_DETAIL,
    copyLabel: 'Copy',
    copiedLabel: 'Copied.',
    doneLabel: 'Close',
    onCopy,
    onDone,
    ...overrides,
  },
});

/**
 * There is no loading or empty state: the actions need no read before they are offered.
 */
const meta = {
  title: 'Components/UserRecovery',
  component: UserRecoveryView,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  beforeEach: () => {
    for (const mock of [onAction, onConfirm, onCancel, onDone, onCopy, onBack, onRetry]) mock.mockClear();
  },
} satisfies Meta<typeof UserRecoveryView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The three recovery actions under one line of advice. Choosing a row reports it; the caller asks before it runs. */
export const Actions: Story = {
  args: actions(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: TITLE })).toBeVisible();
    await expect(canvas.getByText(NOTE)).toBeVisible();
    const list = canvas.getByRole('list', { name: 'Recovery actions' });
    await expect(within(list).getAllByRole('button')).toHaveLength(3);
    await userEvent.click(within(list).getByRole('button', { name: /Reset two-factor/ }));
    await expect(onAction).toHaveBeenCalledTimes(1);
    await expect(onAction).toHaveBeenLastCalledWith('clear');
  },
};

/** An action run straight from the list is in flight: every row is locked, and the chosen one is marked busy. */
export const ActionsBusy: Story = {
  args: actions('reset_link'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = canvas.getByRole('list', { name: 'Recovery actions' });
    await expect(list).toHaveAttribute('aria-busy', 'true');
    for (const button of within(list).getAllByRole('button')) await expect(button).toBeDisabled();
    await expect(within(list).getByRole('button', { name: /Email a reset link/ })).toHaveAttribute('aria-busy', 'true');
    await expect(within(list).getByRole('button', { name: /Reset two-factor/ })).not.toHaveAttribute('aria-busy');
  },
};

/** Asking before a reset link is emailed: the question, what it removes, and a primary confirm button. */
export const ConfirmResetLink: Story = {
  args: confirm('Email this user a reset link?', 'This removes their trusted devices.', 'Email link'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Email this user a reset link?')).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent('This removes their trusted devices.');
    const send = canvas.getByRole('button', { name: 'Email link' });
    await expect(send).toHaveFocus();
    await expect(send).toHaveClass('passflow-button--primary');
    await userEvent.click(send);
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/** Asking before two-factor is reset: the question, what it removes, a red confirm button, and a cancel that makes no call. */
export const ConfirmClear: Story = {
  args: confirm(RESET_MESSAGE, RESET_WARNING, 'Reset', { tone: 'warning' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(RESET_MESSAGE)).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent(RESET_WARNING);
    const reset = canvas.getByRole('button', { name: 'Reset' });
    await expect(reset).toHaveFocus();
    await expect(reset).toHaveClass('passflow-button--warning');
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
    await expect(onConfirm).not.toHaveBeenCalled();
  },
};

/** Asking before a one-time code is created: the question, what the code does, and a primary confirm button. */
export const ConfirmBypassCode: Story = {
  args: confirm('Create a one-time code for this user?', 'The code signs them in once without two-factor.', 'Create code'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Create a one-time code for this user?')).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent('The code signs them in once without two-factor.');
    const create = canvas.getByRole('button', { name: 'Create code' });
    await expect(create).toHaveClass('passflow-button--primary');
    await userEvent.click(create);
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/** The confirmed action is in flight: confirm spins and ignores presses, cancel is disabled. */
export const Busy: Story = {
  args: confirm(RESET_MESSAGE, RESET_WARNING, 'Reset', { busy: true, tone: 'warning' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reset = canvas.getByRole('button', { name: 'Reset' });
    await expect(reset).toHaveAttribute('aria-busy', 'true');
    await expect(reset).toHaveAttribute('aria-disabled', 'true');
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await userEvent.click(reset);
    await expect(onConfirm).not.toHaveBeenCalled();
  },
};

/** The reset link was emailed. The link itself is never shown. */
export const ResetLinkSent: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'done',
      message: RESULT_MESSAGE,
      detail: 'We emailed them a reset link. It works until Dec 5, 2026, 10:00 AM.',
      doneLabel: 'Close',
      onDone,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(RESULT_MESSAGE);
    await expect(canvas.getByText('We emailed them a reset link. It works until Dec 5, 2026, 10:00 AM.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Close' }));
    await expect(onDone).toHaveBeenCalledTimes(1);
  },
};

/** The server made the reset link and could not email it: the user has nothing, so this is a failure with a way back. */
export const ResetLinkNotSent: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'failed',
      message: "We couldn't email the reset link. Go back to try again or create a one-time code.",
      backLabel: 'Back',
      onBack,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      "We couldn't email the reset link. Go back to try again or create a one-time code.",
    );
    await expect(canvas.queryByRole('button', { name: 'Try again' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(onBack).toHaveBeenCalledTimes(1);
  },
};

/** Two-factor was reset: the user sets it up again at their next sign-in. */
export const Cleared: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'done',
      message: RESULT_MESSAGE,
      detail: "They'll set up two-factor again at their next sign-in.",
      doneLabel: 'Close',
      onDone,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(RESULT_MESSAGE);
    await expect(canvas.getByText("They'll set up two-factor again at their next sign-in.")).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Close' })).toBeEnabled();
  },
};

/** The one-time code, shown once, with a copy link under it and a close button. */
export const BypassCode: Story = {
  args: codeState(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status', { name: CODE_LABEL })).toHaveTextContent(CODE);
    await expect(canvas.getByText(CODE_DETAIL)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Copy' }));
    await expect(onCopy).toHaveBeenCalledTimes(1);
    // The line under the link is filled only when the caller reports how the copy ended.
    await expect(canvas.getByTestId('user-recovery-copy-status')).toBeEmptyDOMElement();
    await userEvent.click(canvas.getByRole('button', { name: 'Close' }));
    await expect(onDone).toHaveBeenCalledTimes(1);
  },
};

/** The code reached the clipboard: the line under the copy link says so, and the link keeps its label. */
export const BypassCodeCopied: Story = {
  args: codeState({ copied: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Copy' })).toBeVisible();
    await expect(canvas.getByTestId('user-recovery-copy-status')).toHaveTextContent('Copied.');
  },
};

/** The clipboard was denied or missing: the same line says to copy by hand. */
export const BypassCodeCopyFailed: Story = {
  args: codeState({ copyError: COPY_FAILED }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Copy' })).toBeVisible();
    await expect(canvas.getByTestId('user-recovery-copy-status')).toHaveTextContent(COPY_FAILED);
    await expect(canvas.getByRole('status', { name: CODE_LABEL })).toHaveTextContent(CODE);
  },
};

/** The server wants a fresher sign-in with a second factor, and none was obtained. */
export const StepUp: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'step_up',
      message: "Confirm it's you first.",
      detail: 'Sign in with two-factor, then try again.',
      backLabel: 'Back',
      onBack,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent("Confirm it's you first.");
    await expect(canvas.getByText('Sign in with two-factor, then try again.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(onBack).toHaveBeenCalledTimes(1);
  },
};

/** The action failed for no reason the server named: a retry and a way back. */
// biome-ignore lint/suspicious/noShadowRestrictedNames: the export name is the story id `--error`.
export const Error: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'failed',
      message: 'Something went wrong.',
      retryLabel: 'Try again',
      backLabel: 'Back',
      onRetry,
      onBack,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Something went wrong.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(onBack).toHaveBeenCalledTimes(1);
  },
};

/** The action was refused and running it again at once cannot help: the reason and a way back, no retry. */
export const ErrorNoRetry: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'failed',
      message: 'Too many tries. Try again in 5 minutes.',
      backLabel: 'Back',
      onBack,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Too many tries. Try again in 5 minutes.');
    await expect(canvas.queryByRole('button', { name: 'Try again' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(onBack).toHaveBeenCalledTimes(1);
  },
};
