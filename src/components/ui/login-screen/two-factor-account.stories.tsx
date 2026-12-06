import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import {
  twoFactorAdminCodeNoTrustMessage,
  twoFactorRecoverySubtitle,
  twoFactorSigningInAsLabel,
  twoFactorSwitchLimitedMessage,
  twoFactorUseAnotherWayLabel,
  twoFactorUseAnotherWayPrompt,
} from '@/utils';
import { LoginScreen } from './login-screen';
import type { LoginTwoFactorCodeAccount, LoginTwoFactorCodeState } from './types';

/** Code entry at sign-in that names the account the code is for. The copy is what the forms pass. */
const meta = {
  title: 'Components/LoginScreen/Two Factor Account',
  component: LoginScreen,
  parameters: {
    controls: { disable: true },
  },
} satisfies Meta<typeof LoginScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

const emailAccount: LoginTwoFactorCodeAccount = { prompt: twoFactorSigningInAsLabel, hint: 'h***@example.com' };
const phoneAccount: LoginTwoFactorCodeAccount = { prompt: twoFactorSigningInAsLabel, hint: '***-***-1234' };

const common = {
  kind: 'two-factor-code',
  code: '',
  trustDevice: { label: 'Trust this device', checked: false, onChange: fn() },
  canSubmit: false,
  submitLabel: 'Verify',
  busyLabel: 'Verifying…',
  testId: 'two-factor-code',
  onCodeChange: fn(),
  onSubmit: fn(),
} as const;

const totpCode = (account: LoginTwoFactorCodeAccount): LoginTwoFactorCodeState => ({
  ...common,
  factor: { type: 'totp', digits: 6 },
  label: 'Verification code',
  alternate: { prompt: 'Lost your device?', label: 'Use recovery code', onClick: fn() },
  account,
});

const recoveryCode = (account: LoginTwoFactorCodeAccount): LoginTwoFactorCodeState => ({
  ...common,
  factor: { type: 'recovery', placeholder: 'XXXX-XXXX-XXXX' },
  label: 'Recovery Code',
  alternate: { prompt: 'Have your device?', label: 'Use authenticator code', onClick: fn() },
  account,
});

const totpChrome = {
  title: 'Two-Factor Authentication',
  subtitle: 'Enter the 6-digit code from your authenticator app',
};

/** The masked email is a line of the heading, above the trust switch and the boxes. */
export const TotpAccountHint: Story = {
  args: { chrome: totpChrome, state: totpCode(emailAccount) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('h***@example.com')).toBeVisible();
    await expect(canvasElement).toHaveTextContent('Signing in as h***@example.com');
  },
};

/** The recovery entry names the same account. The note under the switch also describes the field. */
export const RecoveryAccountHint: Story = {
  args: {
    chrome: { title: 'Use Recovery Code', subtitle: twoFactorRecoverySubtitle },
    state: { ...recoveryCode(emailAccount), note: twoFactorAdminCodeNoTrustMessage },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement).toHaveTextContent('Signing in as h***@example.com');
    await expect(canvas.getByText(twoFactorRecoverySubtitle)).toBeVisible();
    await expect(canvas.getByText(twoFactorAdminCodeNoTrustMessage)).toBeVisible();
    await expect(canvas.getByRole('textbox', { name: 'Recovery Code' })).toHaveAccessibleDescription(
      twoFactorAdminCodeNoTrustMessage,
    );
  },
};

/** A switch of method was refused: the link goes to the other methods, and the note does not mark the code invalid. */
export const SwitchRefused: Story = {
  args: {
    chrome: totpChrome,
    state: {
      ...totpCode(emailAccount),
      alternate: { prompt: twoFactorUseAnotherWayPrompt, label: twoFactorUseAnotherWayLabel, onClick: fn() },
      alert: { message: twoFactorSwitchLimitedMessage, tone: 'info' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(twoFactorSwitchLimitedMessage);
    await expect(canvas.queryByRole('alert')).toBeNull();
    await expect(canvas.getByRole('button', { name: twoFactorUseAnotherWayLabel })).toBeEnabled();
  },
};

/** A long masked address wraps inside the heading instead of widening it. */
export const LongAccountHint: Story = {
  args: {
    chrome: totpChrome,
    state: totpCode({
      prompt: twoFactorSigningInAsLabel,
      hint: 'a***************************@mail.corporate-department.example.com',
    }),
  },
};

/** A setup screen at sign-in names the account through the chrome: the state itself carries no account. */
export const SetupAccountHint: Story = {
  args: {
    chrome: { title: 'Set Up Two-Factor Authentication', account: emailAccount },
    state: {
      kind: 'status',
      tone: 'info',
      message: 'Your account needs two-factor authentication. We can email you a link to set it up.',
      testId: 'two-factor-email-link',
      primaryAction: { label: 'Email me a setup link', onClick: fn() },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('h***@example.com')).toBeVisible();
    await expect(canvasElement).toHaveTextContent('Signing in as h***@example.com');
  },
};

/** An account known by its phone number: the server leaves the last four digits. */
export const PhoneAccountHint: Story = {
  args: { chrome: totpChrome, state: totpCode(phoneAccount) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement).toHaveTextContent('Signing in as ***-***-1234');
  },
};
