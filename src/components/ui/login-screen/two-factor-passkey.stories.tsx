import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  twoFactorPasskeyNotUsedMessage as notUsedMessage,
  twoFactorPasskeyRejectedMessage as rejectedMessage,
  twoFactorBackToSignInLabel,
  twoFactorSignInOverMessage,
  twoFactorSigningInAsLabel,
} from '@/utils/auth-error';
import { LoginScreen } from './login-screen';
import type { LoginScreenProps, LoginTwoFactorPasskeyState } from './types';

const handlers = { onAction: fn(), onAlternate: fn(), onTrustDevice: fn(), onBackToSignIn: fn() };

const passkey = (overrides: Partial<LoginTwoFactorPasskeyState> = {}): LoginScreenProps => ({
  chrome: { title: 'Two-Factor Authentication', subtitle: 'Use your passkey to finish signing in' },
  state: {
    kind: 'two-factor-passkey',
    account: { prompt: twoFactorSigningInAsLabel, hint: 'h***@example.com' },
    trustDevice: { label: 'Trust this device', checked: false, onChange: handlers.onTrustDevice },
    phase: 'idle',
    actionLabel: 'Use your passkey',
    busyLabel: 'Waiting for your passkey...',
    alternate: { prompt: "Can't use this method?", label: 'Use another way', onClick: handlers.onAlternate },
    testId: 'two-factor-passkey',
    onAction: handlers.onAction,
    ...overrides,
  },
});

/** A passkey as the second factor at sign-in. */
const meta = {
  title: 'Components/LoginScreen/Two Factor Passkey',
  component: LoginScreen,
  parameters: {
    controls: { disable: true },
  },
  beforeEach: () => {
    for (const handler of Object.values(handlers)) handler.mockClear();
  },
} satisfies Meta<typeof LoginScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing has started: the prompt waits for a press. */
export const Idle: Story = {
  args: passkey(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement).toHaveTextContent('Signing in as h***@example.com');

    await userEvent.click(canvas.getByRole('switch', { name: 'Trust this device' }));
    await expect(handlers.onTrustDevice).toHaveBeenLastCalledWith(true);
    await userEvent.click(canvas.getByRole('button', { name: 'Use your passkey' }));
    await expect(handlers.onAction).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Use another way' }));
    await expect(handlers.onAlternate).toHaveBeenCalledTimes(1);
  },
};

/** The browser is asking for the passkey: everything is locked, and the button keeps keyboard focus. */
export const Prompting: Story = {
  args: passkey({ phase: 'prompting' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const action = canvas.getByRole('button', { name: 'Waiting for your passkey...' });
    await expect(action).toHaveAttribute('aria-busy', 'true');
    action.focus();
    await userEvent.keyboard('{Enter}');
    await expect(action).toHaveFocus();
    await expect(handlers.onAction).not.toHaveBeenCalled();
    await expect(canvas.getByRole('switch', { name: 'Trust this device' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Use another way' })).toBeDisabled();
  },
};

/** The server is checking the passkey: everything stays locked. */
export const Verifying: Story = {
  args: passkey({ phase: 'verifying', busyLabel: 'Verifying...' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Verifying...' })).toHaveAttribute('aria-disabled', 'true');
    await expect(canvas.getByRole('switch', { name: 'Trust this device' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Use another way' })).toBeDisabled();
  },
};

/** The prompt was cancelled, timed out or found no passkey here: nothing was sent. The error is a box above the button, as wide as it. */
export const NotUsed: Story = {
  args: passkey({ alert: { message: notUsedMessage, tone: 'error' } }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(notUsedMessage);
    await expect(canvas.getByRole('button', { name: 'Use your passkey' })).toHaveAccessibleDescription(notUsedMessage);
  },
};

/** The server rejected the passkey: stay and try again. */
export const Rejected: Story = {
  args: passkey({ alert: { message: rejectedMessage, tone: 'error' } }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(rejectedMessage);
    await expect(canvas.getByRole('button', { name: 'Use your passkey' })).toBeEnabled();
  },
};

/** The passkey cannot be used any more: only the way out is left. */
export const Locked: Story = {
  args: passkey({
    locked: true,
    alert: { message: twoFactorSignInOverMessage, tone: 'info' },
    secondaryAction: { label: twoFactorBackToSignInLabel, onClick: handlers.onBackToSignIn },
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(twoFactorSignInOverMessage);
    await expect(canvas.getByRole('switch', { name: 'Trust this device' })).toBeDisabled();
    await expect(canvas.queryByRole('button', { name: 'Use your passkey' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Use another way' })).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Back to sign in' })).toBeEnabled();
  },
};

/** The server says this sign-in may not ask to trust the device, so the switch is gone. */
export const NoTrustDevice: Story = {
  args: passkey({ trustDevice: undefined }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('switch')).toBeNull();
  },
};

export const DarkTheme: Story = {
  args: passkey(),
  globals: { theme: 'Dark' },
};

/** The error box on the dark surface. */
export const NotUsedDarkTheme: Story = {
  args: passkey({ alert: { message: notUsedMessage, tone: 'error' } }),
  globals: { theme: 'Dark' },
};
