import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { twoFactorWrongSentCodeMessage, verificationRequestErrorMessage } from '@/utils';
import { LoginSentCodeCard } from './sent-code-card';
import { LoginScreenShell } from './shell';

/** The card of a passwordless sign-in that waits for an emailed or texted code, on its screen. */
const meta = {
  title: 'Components/LoginScreen/Sent Code Card',
  component: LoginSentCodeCard,
  parameters: {
    controls: { disable: true },
  },
  decorators: [
    (Story) => (
      <LoginScreenShell title='Verify your email' subtitle='We sent a code to your email address'>
        <Story />
      </LoginScreenShell>
    ),
  ],
  args: {
    address: { kind: 'email', value: 'mailbox@example.com', onEdit: fn() },
    length: 6,
    code: '',
    onCodeChange: fn(),
  },
} satisfies Meta<typeof LoginSentCodeCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The code was sent, and nothing is typed yet. */
export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole('textbox', { name: 'Verification code' });
    await expect(field).toHaveValue('');
    await expect(field).not.toHaveAttribute('aria-invalid');
  },
};

/** All digits are in. */
export const Filled: Story = {
  args: { code: '613907' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('textbox', { name: 'Verification code' })).toHaveValue('613907');
  },
};

/** The code is wrong, and the user can correct it. */
export const WrongCode: Story = {
  args: { code: '111111', error: twoFactorWrongSentCodeMessage },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorWrongSentCodeMessage);
    const field = canvas.getByRole('textbox', { name: 'Verification code' });
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAccessibleDescription(twoFactorWrongSentCodeMessage);
  },
};

/** The request ended: a longer text wraps and keeps the card's width. */
export const Expired: Story = {
  args: { code: '613907', error: verificationRequestErrorMessage },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(verificationRequestErrorMessage);
  },
};
