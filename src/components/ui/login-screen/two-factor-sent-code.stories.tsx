import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import {
  twoFactorCodeExpiredMessage,
  twoFactorCodeSentNote,
  twoFactorMethodsListLabel,
  twoFactorMethodsSubtitle,
  twoFactorResendLabel,
  twoFactorSendLimitedMessage,
  twoFactorSignInMethodLabels,
  twoFactorSigningInAsLabel,
  twoFactorSmsQuotaMessage,
  twoFactorUseAnotherWayLabel,
  twoFactorUseAnotherWayPrompt,
  twoFactorUseRecoveryCodeLabel,
  twoFactorWrongSentCodeMessage,
} from '@/utils';
import { LoginScreen } from './login-screen';
import type { LoginTwoFactorCodeState } from './types';

/** A second factor the server emailed or texted: where it went, how long it holds, and a resend with its countdown. */
const meta = {
  title: 'Components/LoginScreen/Two Factor Sent Code',
  component: LoginScreen,
  parameters: {
    controls: { disable: true },
  },
} satisfies Meta<typeof LoginScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

const emailNote = twoFactorCodeSentNote('j***@e***.com', 5);

const sentCode = (fields: Partial<LoginTwoFactorCodeState> = {}): LoginTwoFactorCodeState => ({
  kind: 'two-factor-code',
  factor: { type: 'sent', digits: 6 },
  label: 'Verification code',
  code: '',
  account: { prompt: twoFactorSigningInAsLabel, hint: 'j***@e***.com' },
  trustDevice: { label: 'Trust this device', checked: false, onChange: fn() },
  note: emailNote,
  canSubmit: false,
  submitLabel: 'Verify',
  busyLabel: 'Verifying…',
  alternate: { prompt: twoFactorUseAnotherWayPrompt, label: twoFactorUseAnotherWayLabel, onClick: fn() },
  resend: { restartKey: 'challenge-1', label: twoFactorResendLabel, onResend: fn() },
  autoFocus: true,
  testId: 'two-factor-sent-code',
  onCodeChange: fn(),
  onSubmit: fn(),
  ...fields,
});

const emailChrome = { title: 'Two-Factor Authentication', subtitle: 'Enter the code we emailed you' };
const textChrome = { title: 'Two-Factor Authentication', subtitle: 'Enter the code we texted you' };

/** The code went out: the note says where and for how long, and the resend counts down first. */
export const EmailCodeSent: Story = {
  args: { chrome: emailChrome, state: sentCode() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(emailNote)).toBeVisible();
    await expect(canvas.getByRole('textbox', { name: 'Verification code' })).toHaveAccessibleDescription(emailNote);
    const resend = canvas.getByRole('button', { name: twoFactorResendLabel });
    await expect(resend).toHaveAttribute('aria-disabled', 'true');
  },
};

/** A texted code, with the masked phone number. */
export const TextCodeSent: Story = {
  args: {
    chrome: textChrome,
    state: sentCode({
      account: { prompt: twoFactorSigningInAsLabel, hint: '***-***-1234' },
      note: twoFactorCodeSentNote('***-***-1234', 10),
    }),
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent('We sent a code to ***-***-1234. It expires in 10 minutes.');
  },
};

/** An app that sends eight-digit codes: one box per digit. */
export const EightDigitCode: Story = {
  args: { chrome: emailChrome, state: sentCode({ factor: { type: 'sent', digits: 8 } }) },
};

/** An app that sends four-digit codes. */
export const FourDigitCode: Story = {
  args: {
    chrome: textChrome,
    state: sentCode({ factor: { type: 'sent', digits: 4 }, note: twoFactorCodeSentNote('***-***-1234', 5) }),
  },
};

/** A wrong code marks the field invalid; the resend stays. */
export const WrongCode: Story = {
  args: { chrome: emailChrome, state: sentCode({ alert: { message: twoFactorWrongSentCodeMessage, tone: 'error' } }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorWrongSentCodeMessage);
    await expect(canvas.getByRole('button', { name: twoFactorResendLabel })).toBeVisible();
  },
};

/** The code no longer works: a notice, not an error, that points at the resend. */
export const CodeExpired: Story = {
  args: { chrome: emailChrome, state: sentCode({ alert: { message: twoFactorCodeExpiredMessage, tone: 'info' } }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(twoFactorCodeExpiredMessage);
    await expect(canvas.queryByRole('alert')).toBeNull();
  },
};

/**
 * A resend the text quota refused: the code the user has still works, and another way stays on offer. No resend:
 * the month's texts are spent, so another send could only be refused.
 */
export const TextQuotaReached: Story = {
  args: {
    chrome: textChrome,
    state: sentCode({
      note: twoFactorCodeSentNote('***-***-1234', 5),
      alert: { message: twoFactorSmsQuotaMessage, tone: 'info' },
      resend: undefined,
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(twoFactorSmsQuotaMessage);
    await expect(canvas.getByRole('button', { name: twoFactorUseAnotherWayLabel })).toBeEnabled();
    await expect(canvas.queryByRole('button', { name: twoFactorResendLabel })).toBeNull();
  },
};

/** A resend the send limit refused says when to try again. */
export const SendLimitReached: Story = {
  args: { chrome: emailChrome, state: sentCode({ alert: { message: twoFactorSendLimitedMessage(45), tone: 'info' } }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Too many codes were sent. Try again in 45 seconds.');
  },
};

/** The server asked for a long wait: the resend counts down from it, in minutes and seconds. */
export const SendLimitLongWait: Story = {
  args: {
    chrome: emailChrome,
    state: sentCode({
      alert: { message: twoFactorSendLimitedMessage(600), tone: 'info' },
      resend: { restartKey: 'challenge-1:limited:1', cooldownSeconds: 600, label: twoFactorResendLabel, onResend: fn() },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Try again in 10 minutes.');
    const resend = canvas.getByRole('button', { name: twoFactorResendLabel });
    await expect(resend).toHaveTextContent('(10:00)');
    await expect(resend).toHaveAttribute('aria-disabled', 'true');
  },
};

/** A verify in flight locks the code, the resend and the link. */
export const Verifying: Story = {
  args: { chrome: emailChrome, state: sentCode({ code: '123456', canSubmit: true, busy: true }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Verifying…' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: twoFactorResendLabel })).toHaveAttribute('aria-disabled', 'true');
  },
};

/** The other methods, with email and text codes among them, after the text quota refused a code. */
export const MethodsAfterTextQuota: Story = {
  args: {
    chrome: { title: 'Two-Factor Authentication', subtitle: twoFactorMethodsSubtitle },
    state: {
      kind: 'two-factor-methods',
      label: twoFactorMethodsListLabel,
      options: [
        { id: 'email_otp', label: twoFactorSignInMethodLabels.email_otp },
        { id: 'totp', label: twoFactorSignInMethodLabels.totp },
        { id: 'recovery_codes', label: twoFactorSignInMethodLabels.recovery_codes },
      ],
      error: twoFactorSmsQuotaMessage,
      secondaryAction: { label: 'Back to sign in', onClick: fn() },
      autoFocus: true,
      testId: 'two-factor-methods',
      onSelect: fn(),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorSmsQuotaMessage);
    await expect(canvas.getByRole('button', { name: 'Email code' })).toBeEnabled();
  },
};

/** The first code could not be sent and no other method is known: a recovery code still works. */
export const FirstCodeRefused: Story = {
  args: {
    chrome: { title: 'Two-Factor Authentication' },
    state: {
      kind: 'status',
      tone: 'info',
      message: twoFactorSmsQuotaMessage,
      testId: 'two-factor-refused',
      primaryAction: { label: twoFactorUseRecoveryCodeLabel, onClick: fn() },
      secondaryAction: { label: 'Back to sign in', onClick: fn() },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: twoFactorUseRecoveryCodeLabel })).toBeEnabled();
  },
};

/** The code step on the dark surface. */
export const DarkTheme: Story = {
  args: { chrome: emailChrome, state: sentCode() },
  globals: { theme: 'Dark' },
};

/** The text quota notice on the dark surface. */
export const TextQuotaDarkTheme: Story = {
  args: {
    chrome: textChrome,
    state: sentCode({ alert: { message: twoFactorSmsQuotaMessage, tone: 'info' }, resend: undefined }),
  },
  globals: { theme: 'Dark' },
};
