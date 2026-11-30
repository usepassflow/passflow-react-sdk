import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { twoFactorTryAgainMessage } from '@/utils/auth-error';
import { LoginScreen } from './login-screen';
import type { LoginScreenProps, LoginTwoFactorMethodsState } from './types';

const handlers = { onSelect: fn(), onBack: fn() };

const choosing = (overrides: Partial<LoginTwoFactorMethodsState> = {}): LoginScreenProps => ({
  chrome: { title: 'Two-Factor Authentication', subtitle: 'Choose another way to sign in' },
  state: {
    kind: 'two-factor-methods',
    label: 'Other ways to sign in',
    options: [
      { id: 'passkey', label: 'Passkey', description: 'Use a passkey saved on this device' },
      { id: 'recovery_codes', label: 'Recovery code' },
    ],
    secondaryAction: { label: 'Back', onClick: handlers.onBack },
    testId: 'two-factor-methods',
    onSelect: handlers.onSelect,
    ...overrides,
  },
});

/** The other second factors a sign-in can use. */
const meta = {
  title: 'Components/LoginScreen/Two Factor Methods',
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

/** A row reports its method; Back reports only itself. */
export const TwoOptions: Story = {
  args: choosing(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = within(canvas.getByRole('list', { name: 'Other ways to sign in' }));
    await expect(list.getAllByRole('button')).toHaveLength(2);

    await userEvent.click(list.getByRole('button', { name: /^Passkey/ }));
    await expect(handlers.onSelect).toHaveBeenLastCalledWith('passkey');
    await userEvent.click(list.getByRole('button', { name: 'Recovery code' }));
    await expect(handlers.onSelect).toHaveBeenLastCalledWith('recovery_codes');
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(handlers.onBack).toHaveBeenCalledTimes(1);
    await expect(handlers.onSelect).toHaveBeenCalledTimes(2);
  },
};

export const OneOption: Story = {
  args: choosing({ options: [{ id: 'totp', label: 'Authenticator app' }] }),
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByRole('list', { name: 'Other ways to sign in' });
    await expect(within(list).getAllByRole('button')).toHaveLength(1);
  },
};

/** The chosen row shows the spinner, keeps keyboard focus and ignores presses; the other row and Back are disabled. */
export const Switching: Story = {
  args: choosing({ busyId: 'passkey' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const passkey = canvas.getByRole('button', { name: /^Passkey/ });
    await expect(passkey).toHaveAttribute('aria-busy', 'true');
    passkey.focus();
    await userEvent.keyboard('{Enter}');
    await expect(passkey).toHaveFocus();
    await expect(handlers.onSelect).not.toHaveBeenCalled();
    await expect(canvas.getByRole('button', { name: 'Recovery code' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Back' })).toBeDisabled();
  },
};

/** The switch failed: the rows can be pressed again. */
export const SwitchFailed: Story = {
  args: choosing({ error: twoFactorTryAgainMessage }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorTryAgainMessage);
    await expect(canvas.getByRole('button', { name: /^Passkey/ })).toBeEnabled();
  },
};

export const DarkTheme: Story = {
  args: choosing(),
  globals: { theme: 'Dark' },
};
