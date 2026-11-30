import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  type TwoFactorPreferredMethodState,
  TwoFactorPreferredMethodView,
  type TwoFactorPreferredMethodViewProps,
} from './two-factor-preferred-method';

type ReadyState = Extract<TwoFactorPreferredMethodState, { kind: 'ready' }>;

const onSelect = fn();
const onRetry = fn();

const ready = (overrides: Partial<ReadyState> = {}): TwoFactorPreferredMethodViewProps => ({
  state: {
    kind: 'ready',
    label: 'Preferred sign-in method',
    none: { label: 'No preference', description: 'Sign-in picks the method.' },
    options: [
      { method: 'totp', label: 'Authenticator app' },
      { method: 'email_otp', label: 'Email code' },
      { method: 'passkey', label: 'Passkey' },
    ],
    preferred: null,
    onSelect,
    ...overrides,
  },
});

const meta = {
  title: 'Components/TwoFactorPreferredMethod',
  component: TwoFactorPreferredMethodView,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  beforeEach: () => {
    onSelect.mockClear();
    onRetry.mockClear();
  },
} satisfies Meta<typeof TwoFactorPreferredMethodView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The first read is in flight. */
export const Loading: Story = {
  args: { state: { kind: 'loading', message: 'Loading your sign-in methods...' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Loading your sign-in methods...');
  },
};

/** Nothing is preferred: the "no preference" row is the pressed one. */
export const NoPreference: Story = {
  args: ready(),
  play: async ({ canvasElement }) => {
    const group = within(canvasElement).getByRole('list', { name: 'Preferred sign-in method' });
    await expect(within(group).getByRole('button', { name: /No preference/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(within(group).getByRole('button', { name: 'Authenticator app' })).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(within(group).getByRole('button', { name: 'Email code' }));
    await expect(onSelect).toHaveBeenCalledTimes(1);
    await expect(onSelect).toHaveBeenLastCalledWith('email_otp');
  },
};

/** A method is preferred; choosing the "no preference" row reports `null`. */
export const Preferred: Story = {
  args: ready({ preferred: 'totp' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Authenticator app' })).toHaveAttribute('aria-pressed', 'true');
    const none = canvas.getByRole('button', { name: /No preference/ });
    await expect(none).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(none);
    await expect(onSelect).toHaveBeenCalledTimes(1);
    await expect(onSelect).toHaveBeenLastCalledWith(null);
  },
};

/** A write is in flight and no row was activated in this view: every row is disabled. */
export const Busy: Story = {
  args: ready({ preferred: 'totp', busy: true }),
  play: async ({ canvasElement }) => {
    const rows = within(canvasElement).getAllByRole('button');
    await expect(rows).toHaveLength(4);
    for (const row of rows) {
      await expect(row).toBeDisabled();
      await userEvent.click(row, { pointerEventsCheck: 0 });
    }
    await expect(onSelect).not.toHaveBeenCalled();
  },
};

/**
 * The user activates a row and the write starts: that row shows the spinner,
 * keeps keyboard focus and ignores further presses; the others are disabled.
 */
export const Saving: Story = {
  args: ready(),
  render: ({ state, testId }) => {
    const [busy, setBusy] = useState(false);
    if (state.kind !== 'ready') return <TwoFactorPreferredMethodView state={state} testId={testId} />;
    return (
      <TwoFactorPreferredMethodView
        testId={testId}
        state={{
          ...state,
          busy,
          onSelect: (method) => {
            setBusy(true);
            state.onSelect(method);
          },
        }}
      />
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const totp = canvas.getByRole('button', { name: 'Authenticator app' });
    totp.focus();
    await userEvent.keyboard('{Enter}');

    await expect(onSelect).toHaveBeenCalledTimes(1);
    await expect(onSelect).toHaveBeenLastCalledWith('totp');
    await expect(totp).toHaveAttribute('aria-busy', 'true');
    await expect(totp).toHaveAttribute('aria-disabled', 'true');
    await expect(totp).toHaveFocus();
    await expect(canvas.getByRole('button', { name: 'Email code' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: /No preference/ })).toBeDisabled();

    await userEvent.keyboard('{Enter}');
    await expect(onSelect).toHaveBeenCalledTimes(1);
  },
};

/** The write was refused: the preference is unchanged and the reason sits under the list. */
export const WriteError: Story = {
  args: ready({ preferred: 'totp', error: 'This method cannot be used to sign in here. Choose another.' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('This method cannot be used to sign in here. Choose another.');
    await expect(canvas.getByRole('button', { name: 'Authenticator app' })).toHaveAttribute('aria-pressed', 'true');
  },
};

/** The read failed: the message and a way to try again. */
export const Failed: Story = {
  args: {
    state: {
      kind: 'failed',
      message: 'We could not load your sign-in methods. Try again.',
      retryLabel: 'Try again',
      onRetry,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('We could not load your sign-in methods. Try again.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

/** The user holds no method to choose from. */
export const Empty: Story = {
  args: { state: { kind: 'empty', message: 'You have no two-factor method to choose from yet.' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('You have no two-factor method to choose from yet.');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** Rows with a second line each, on the dark theme. */
export const DarkTheme: Story = {
  args: ready({
    preferred: 'push_fcm',
    options: [
      { method: 'totp', label: 'Authenticator app', description: 'A code from your authenticator app' },
      { method: 'push_fcm', label: 'Push notification', description: 'On your phone' },
      { method: 'push_webpush', label: 'Push notification', description: 'In this browser' },
    ],
  }),
  globals: { theme: 'Dark' },
};
