import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { UserRecoveryView, type UserRecoveryViewProps } from './user-recovery';

const onAction = fn();
const onConfirm = fn();
const onCancel = fn();
const onDone = fn();
const onCopy = fn();
const onBack = fn();
const onRetry = fn();

const TITLE = 'Two-factor recovery';

const confirm = (message: string, confirmLabel: string, tone: 'warning' | 'default', busy = false): UserRecoveryViewProps => ({
  title: TITLE,
  state: { kind: 'confirm', message, confirmLabel, cancelLabel: 'Cancel', tone, busy, onConfirm, onCancel },
});

const CLEAR_MESSAGE = "Remove this user's authenticator app and recovery codes? Their trusted devices are forgotten.";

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

/** The three recovery actions; choosing one asks for confirmation. */
export const Actions: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'actions',
      label: 'Recovery actions',
      actions: [
        {
          action: 'reset_link',
          label: 'Send a reset link',
          description: 'Emails a link that lets the user set up a new authenticator app. It works for 24 hours.',
        },
        {
          action: 'clear',
          label: 'Clear and re-enrol',
          description:
            'Removes the authenticator app and recovery codes. The user sets up a new factor at their next sign-in. Passkeys stay.',
        },
        {
          action: 'bypass_code',
          label: 'Issue a one-time code',
          description: 'A code the user types instead of their second factor, once, within 15 minutes.',
        },
      ],
      onAction,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: TITLE })).toBeVisible();
    const list = canvas.getByRole('list', { name: 'Recovery actions' });
    await expect(within(list).getAllByRole('button')).toHaveLength(3);
    await userEvent.click(within(list).getByRole('button', { name: /Clear and re-enrol/ }));
    await expect(onAction).toHaveBeenCalledTimes(1);
    await expect(onAction).toHaveBeenLastCalledWith('clear');
  },
};

/** Confirming a reset link: a primary action. */
export const ConfirmResetLink: Story = {
  args: confirm(
    'Send the user a link to replace their authenticator app? Their trusted devices are forgotten.',
    'Send link',
    'default',
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const send = canvas.getByRole('button', { name: 'Send link' });
    await expect(send).toHaveFocus();
    await userEvent.click(send);
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/** Confirming the clear: a warning action; cancel goes back without a call. */
export const ConfirmClear: Story = {
  args: confirm(CLEAR_MESSAGE, 'Clear', 'warning'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(CLEAR_MESSAGE);
    await expect(canvas.getByRole('button', { name: 'Clear' })).toHaveFocus();
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
    await expect(onConfirm).not.toHaveBeenCalled();
  },
};

/** Confirming a bypass code: a warning action. */
export const ConfirmBypassCode: Story = {
  args: confirm(
    'Issue a one-time bypass code? Give it to the user only after you have checked who they are.',
    'Issue code',
    'warning',
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Issue code' }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/** The confirmed action is in flight: confirm spins and ignores presses, cancel is disabled. */
export const Busy: Story = {
  args: confirm(CLEAR_MESSAGE, 'Clear', 'warning', true),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const clear = canvas.getByRole('button', { name: 'Clear' });
    await expect(clear).toHaveAttribute('aria-busy', 'true');
    await expect(clear).toHaveAttribute('aria-disabled', 'true');
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await userEvent.click(clear);
    await expect(onConfirm).not.toHaveBeenCalled();
  },
};

/** The reset link was sent. The link itself is never shown. */
export const ResetLinkSent: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'done',
      message: 'Reset link sent. It works until Dec 5, 2026, 10:00 AM.',
      detail: 'The user was emailed.',
      doneLabel: 'Done',
      onDone,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Reset link sent. It works until Dec 5, 2026, 10:00 AM.')).toBeVisible();
    await expect(canvas.getByText('The user was emailed.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Done' }));
    await expect(onDone).toHaveBeenCalledTimes(1);
  },
};

/** The second factors were cleared. */
export const Cleared: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'done',
      message: 'Second factors cleared. The user enrols again at their next sign-in.',
      doneLabel: 'Done',
      onDone,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Second factors cleared. The user enrols again at their next sign-in.',
    );
    await expect(canvas.getByRole('button', { name: 'Done' })).toBeEnabled();
  },
};

/** The bypass code, shown once, with copy and done. */
export const BypassCode: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'code',
      message: 'Give this code to the user.',
      code: 'K7Q2-9XWD-4M8P',
      codeLabel: 'Bypass code',
      detail: 'Shown once. It works once, until 10:15 AM.',
      copyLabel: 'Copy',
      copiedLabel: 'Copied',
      doneLabel: 'Done',
      onCopy,
      onDone,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status', { name: 'Bypass code' })).toHaveTextContent('K7Q2-9XWD-4M8P');
    await expect(canvas.getByText('Shown once. It works once, until 10:15 AM.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Copy' }));
    await expect(onCopy).toHaveBeenCalledTimes(1);
    // The label changes only when the caller reports the copy resolved.
    await expect(canvas.getByRole('button', { name: 'Copy' })).toBeVisible();
    await expect(canvas.queryByRole('alert')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Done' }));
    await expect(onDone).toHaveBeenCalledTimes(1);
  },
};

const bypassCodeState = (overrides: { copied?: boolean; copyError?: string | null }): UserRecoveryViewProps => ({
  title: TITLE,
  state: {
    kind: 'code',
    message: 'Give this code to the user.',
    code: 'K7Q2-9XWD-4M8P',
    codeLabel: 'Bypass code',
    detail: 'Shown once. It works once, until 10:15 AM.',
    copyLabel: 'Copy',
    copiedLabel: 'Copied',
    doneLabel: 'Done',
    onCopy,
    onDone,
    ...overrides,
  },
});

/** The code reached the clipboard: the copy button says so. */
export const BypassCodeCopied: Story = {
  args: bypassCodeState({ copied: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Copied' })).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Copy' })).toBeNull();
  },
};

/** The clipboard was denied or missing: the label stays and a short note says to copy by hand. */
export const BypassCodeCopyFailed: Story = {
  args: bypassCodeState({ copyError: 'The code could not be copied. Select it and copy it by hand.' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Copy' })).toBeVisible();
    await expect(canvas.getByRole('alert')).toHaveTextContent('The code could not be copied. Select it and copy it by hand.');
    await expect(canvas.getByRole('status', { name: 'Bypass code' })).toHaveTextContent('K7Q2-9XWD-4M8P');
  },
};

/** The server wants a fresher sign-in with a second factor, and none was obtained. */
export const StepUp: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'step_up',
      message: 'Verify it is you first.',
      detail:
        "Recovering a user's two-factor authentication needs a recent sign-in with a second factor. Sign in again with one, then retry.",
      backLabel: 'Back',
      onBack,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Verify it is you first.');
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(onBack).toHaveBeenCalledTimes(1);
  },
};

/** The action was refused: the reason, a retry and a way back. */
// biome-ignore lint/suspicious/noShadowRestrictedNames: the export name is the story id `--error`.
export const Error: Story = {
  args: {
    title: TITLE,
    state: {
      kind: 'failed',
      message: 'Too many recovery actions. Try again in 5 minutes.',
      retryLabel: 'Try again',
      backLabel: 'Back',
      onRetry,
      onBack,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Too many recovery actions. Try again in 5 minutes.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(onBack).toHaveBeenCalledTimes(1);
  },
};
