import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { signOutFailedMessage } from '@/utils/auth-error';
import { LoginScreen } from './login-screen';
import type { LoginScreenProps, LoginSignOutState } from './types';

/**
 * Confirming a sign-out: who is signed in under the title, then Sign out, and Cancel as the link under it. A failed
 * sign-out puts its error in a card above Sign out.
 */
const meta = {
  title: 'Components/LoginScreen/Sign Out',
  component: LoginScreen,
  parameters: {
    layout: 'fullscreen',
    controls: { disable: true },
  },
} satisfies Meta<typeof LoginScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

const state = (overrides: Partial<LoginSignOutState> = {}): LoginSignOutState => ({
  kind: 'sign-out',
  confirmLabel: 'Sign out',
  busyLabel: 'Signing out…',
  cancelLabel: 'Cancel',
  testId: 'sign-out-screen',
  confirmTestId: 'sign-out-confirm',
  cancelTestId: 'sign-out-cancel',
  onConfirm: fn(),
  onCancel: fn(),
  ...overrides,
});

const chrome = { title: 'Sign out of Acme Notes?', subtitle: 'Signed in as alex@example.com' };

const signOutState = (args: LoginScreenProps): LoginSignOutState => {
  if (args.state.kind !== 'sign-out') throw new Error('Expected a sign-out state');
  return args.state;
};

export const Confirm: Story = {
  args: {
    chrome,
    state: state(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const { onConfirm, onCancel } = signOutState(args);
    await expect(canvas.getByText('Signed in as alex@example.com')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Sign out' }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
  },
};

export const ConfirmNoAccount: Story = {
  args: {
    chrome: { title: 'Sign out?' },
    state: state(),
  },
};

export const SigningOut: Story = {
  args: {
    chrome,
    state: state({ busy: true }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Signing out…' })).toHaveAttribute('aria-disabled', 'true');
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  },
};

export const ConfirmError: Story = {
  args: {
    chrome,
    state: state({ error: signOutFailedMessage }),
  },
};

export const LongAccount: Story = {
  args: {
    chrome: { ...chrome, subtitle: 'Signed in as alexandra.montgomery-fitzwilliam@engineering.example-corporation.com' },
    state: state(),
  },
};

export const DarkTheme: Story = {
  args: {
    chrome,
    state: state(),
  },
  globals: { theme: 'Dark' },
};
