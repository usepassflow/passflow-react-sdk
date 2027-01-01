import { type PassflowPasswordPolicySettings, Providers } from '@passflow/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { type FC, useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { signInRefusedAfterResetMessage } from '@/utils/auth-error';
import { LoginScreen } from './login-screen';
import type {
  LoginAccountRecoveryField,
  LoginAccountRecoveryState,
  LoginAccountRecoveryView,
  LoginCredentialsState,
  LoginScreenChrome,
  LoginScreenProps,
  LoginScreenState,
  LoginTwoFactorCodeState,
} from './types';

const handlers = {
  onField: fn(),
  onSubmit: fn(),
  onSelect: fn(),
  onBack: fn(),
  onPasskey: fn(),
  onPassword: fn(),
  onCancel: fn(),
  onLogIn: fn(),
  onResend: fn(),
  onCodeChange: fn(),
  onAskAdmin: fn(),
  onStartAgain: fn(),
  onShowCodes: fn(),
  onNotNow: fn(),
  onCopy: fn(),
  onDownload: fn(),
  onContinue: fn(),
};

/** A recovery, step by step: the steps of its own, and the other states with the words a recovery gives them. */
const meta = {
  title: 'Components/LoginScreen/Account Recovery',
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

const screen = (title: string, state: LoginScreenState, chrome: Partial<LoginScreenChrome> = {}): LoginScreenProps => ({
  chrome: { title, ...chrome },
  state,
});

const signIn = (overrides: Partial<LoginCredentialsState> = {}): LoginScreenProps =>
  screen(
    'Sign In to your account',
    {
      kind: 'credentials',
      methods: {
        identities: [
          {
            id: 'email_or_username',
            label: 'Email',
            selectLabel: 'Use email',
            requiredMessage: 'Email is required',
            format: 'email',
            password: true,
          },
        ],
        passkey: true,
        providers: [],
      },
      passwordPolicy: null,
      forgotPassword: { to: '/forgot-password' },
      footer: { prompt: "Don't have an account?", label: 'Sign Up', to: '/signup' },
      recovery: { to: '/recovery', search: '?client_id=app' },
      onPassword: fn(),
      onPasskey: fn(),
      onProvider: fn(),
      ...overrides,
    },
    { variant: 'sign-in' },
  );

/** The link is under the line about signing up. */
export const SignInWithRecovery: Story = { args: signIn() };

/** With providers only, the links are under the providers. */
export const SignInProvidersWithRecovery: Story = {
  args: signIn({ methods: { identities: [], passkey: false, providers: [Providers.google] } }),
};

type WhoView = Extract<LoginAccountRecoveryView, { step: 'who' }>;
type SetUpView = Extract<LoginAccountRecoveryView, { step: 'set-up' }>;
type DoneView = Extract<LoginAccountRecoveryView, { step: 'done' }>;
type StateOverrides = Partial<Pick<LoginAccountRecoveryState, 'busy' | 'error'>>;

const allAdvice = { passkey: true, password: true, provider: true };

const who = (view: Partial<WhoView> = {}, state: StateOverrides = {}): LoginScreenProps =>
  screen('Get back into your account', {
    kind: 'account-recovery',
    view: {
      step: 'who',
      advice: allAdvice,
      field: 'email',
      onSubmit: handlers.onSubmit,
      onBackToLogin: handlers.onBack,
      ...view,
    },
    testId: 'account-recovery-who',
    ...state,
  });

export const Who: Story = { args: who() };

const allFields: LoginAccountRecoveryField[] = ['email', 'phone', 'username'];

const WhoPlayground: FC = () => {
  const [field, setField] = useState<LoginAccountRecoveryField>('email');
  return (
    <LoginScreen
      {...who({
        advice: { passkey: true, password: false, provider: false },
        field,
        otherFields: allFields.filter((other) => other !== field),
        onField: setField,
      })}
    />
  );
};

/** An app with only passkeys names no login, so the person chooses what to type. */
export const WhoPasskeyOnly: Story = {
  args: who(),
  render: () => <WhoPlayground />,
};

/** The number goes on in its international form. */
export const WhoPhone: Story = {
  args: who({ field: 'phone', advice: { passkey: false, password: true, provider: false } }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText('Phone number'));
    await userEvent.paste('+14155550123');
    await userEvent.click(canvas.getByRole('button', { name: 'Continue' }));
    await expect(handlers.onSubmit).toHaveBeenCalledWith('+14155550123');
  },
};

export const WhoError: Story = {
  args: who({}, { error: 'Too many tries. Try again later.' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('textbox', { name: 'Email' }), ' ann@example.com ');
    await userEvent.click(canvas.getByRole('button', { name: 'Continue' }));
    await expect(handlers.onSubmit).toHaveBeenCalledWith('ann@example.com');
    await userEvent.click(canvas.getByRole('button', { name: 'Back to login' }));
    await expect(handlers.onBack).toHaveBeenCalledOnce();
  },
};

const how = (
  view: Partial<Extract<LoginAccountRecoveryView, { step: 'how' }>> = {},
  state: StateOverrides = {},
): LoginScreenProps =>
  screen('How can you prove it is you?', {
    kind: 'account-recovery',
    view: {
      step: 'how',
      options: ['email_code', 'recovery_code', 'admin_request', 'admin_token'],
      onSelect: handlers.onSelect,
      onBack: handlers.onBack,
      ...view,
    },
    testId: 'account-recovery-how',
    ...state,
  });

/** Each button reports its way. */
export const How: Story = {
  args: how(),
  play: async ({ canvasElement }) => {
    const buttons = within(within(canvasElement).getByRole('list')).getAllByRole('button');
    for (const button of buttons) await userEvent.click(button);
    await expect(handlers.onSelect.mock.calls.flat()).toEqual(['email_code', 'recovery_code', 'admin_request', 'admin_token']);
    buttons[0]?.focus();
  },
};

/** An app that offers no way of its own: a token from an administrator still works. */
export const HowTokenOnly: Story = { args: how({ options: ['admin_token'] }) };

export const HowSending: Story = { args: how({ busyOption: 'email_code' }, { busy: true }) };

export const HowRateLimited: Story = { args: how({}, { error: 'Too many tries. Try again in 5 minutes.' }) };

const emailCode = (message: string, error?: string): LoginScreenProps =>
  screen('Check your email', {
    kind: 'email-code',
    message,
    length: 8,
    error,
    submitLabel: 'Continue',
    resend: { label: 'Send a new code', restartKey: 'recovery-1', onResend: handlers.onResend },
    secondaryAction: { label: 'Back', onClick: handlers.onBack },
    testId: 'account-recovery-email-code',
    onSubmit: handlers.onSubmit,
  });

const codeOnItsWay = 'If ann@example.com is the verified address of an account, a code is on its way. It works for 10 minutes.';

export const EmailCode: Story = { args: emailCode(codeOnItsWay) };

/** A new code is on its way: nothing else can start. */
export const EmailCodeSending: Story = {
  args: screen('Check your email', {
    kind: 'email-code',
    message: codeOnItsWay,
    length: 8,
    submitLabel: 'Continue',
    resend: { label: 'Send a new code', restartKey: 'recovery-1', busy: true, locksStep: true, onResend: handlers.onResend },
    secondaryAction: { label: 'Back', onClick: handlers.onBack },
    testId: 'account-recovery-email-code',
    onSubmit: handlers.onSubmit,
  }),
  play: async ({ canvasElement }) => {
    await userEvent.type(within(canvasElement).getByRole('textbox'), '12345678');
    await expect(handlers.onSubmit).not.toHaveBeenCalled();
  },
};

/** The person typed a phone number or a username. */
export const EmailCodeUnnamedAddress: Story = {
  args: emailCode('If this account has a verified email address, a code is on its way. It works for 10 minutes.'),
};

const wrongCode = 'That code is wrong or no longer works.';

export const EmailCodeWrong: Story = { args: emailCode(codeOnItsWay, wrongCode) };

const code = (
  title: string,
  state: Pick<LoginTwoFactorCodeState, 'factor' | 'label'> & Partial<LoginTwoFactorCodeState>,
): LoginScreenProps =>
  screen(title, {
    kind: 'two-factor-code',
    code: '',
    canSubmit: false,
    submitLabel: 'Continue',
    busyLabel: 'Checking…',
    secondaryAction: { label: 'Back', onClick: handlers.onBack },
    autoFocus: true,
    testId: 'account-recovery-code',
    onCodeChange: handlers.onCodeChange,
    onSubmit: handlers.onSubmit,
    ...state,
  });

export const RecoveryCode: Story = {
  args: code('Enter a recovery code', { factor: { type: 'recovery' }, label: 'Recovery code' }),
};

export const Token: Story = {
  args: code('Enter your recovery token', { factor: { type: 'recovery' }, label: 'Recovery token' }),
};

/** Opened from the administrator's link: the person only presses Continue. */
export const TokenFromLink: Story = {
  args: code('Enter your recovery token', {
    factor: { type: 'recovery' },
    label: 'Recovery token',
    code: 'ABCD-EFGH-JKMN-PQRS',
    canSubmit: true,
  }),
};

export const TokenRefused: Story = {
  args: code('Enter your recovery token', {
    factor: { type: 'recovery' },
    label: 'Recovery token',
    code: 'ABCD-EFGH-JKMN-PQRS',
    canSubmit: true,
    alert: { message: 'That token is wrong or no longer works. Ask your administrator for a new one.', tone: 'error' },
  }),
};

export const Asked: Story = {
  args: screen('We told the administrator', {
    kind: 'status',
    tone: 'info',
    infoIcon: 'info',
    message: 'If we found your account, an administrator got your request. They contact you to check that it is you.',
    primaryAction: { label: 'Back to login', onClick: handlers.onBack },
    testId: 'account-recovery-asked',
  }),
};

const secondFactorTitle = 'One more check';

export const SecondFactor: Story = {
  args: screen(
    secondFactorTitle,
    {
      kind: 'two-factor-methods',
      label: 'Second factors',
      options: [
        { id: 'totp', label: 'Authenticator app' },
        { id: 'sms_otp', label: 'Text a code to +61*****12' },
        { id: 'email_otp', label: 'Email a code' },
        { id: 'recovery_codes', label: 'Recovery code' },
      ],
      autoFocus: true,
      note: "A passkey or a security key can't be used here. You have none of these? Only an administrator can help.",
      secondaryAction: { label: 'Cancel', onClick: handlers.onCancel },
      testId: 'account-recovery-second-factor',
      onSelect: handlers.onSelect,
    },
    { subtitle: 'Your account has a second factor. Use one of these.' },
  ),
};

const otherFactor = { label: 'Use another way', onClick: handlers.onBack };

export const SecondFactorAuthenticator: Story = {
  args: code(secondFactorTitle, {
    factor: { type: 'totp-any-length' },
    label: 'Code from your authenticator app',
    secondaryAction: otherFactor,
  }),
};

export const SecondFactorSentCode: Story = {
  args: code(secondFactorTitle, {
    factor: { type: 'sent', digits: 6 },
    label: 'Code sent to +61*****12',
    resend: { label: 'Send a new code', restartKey: 'challenge-1', onResend: handlers.onResend },
    secondaryAction: otherFactor,
  }),
};

/** A new code is on its way: nothing else can start. */
export const SecondFactorSendingCode: Story = {
  args: code(secondFactorTitle, {
    factor: { type: 'sent', digits: 6 },
    label: 'Code sent to +61*****12',
    code: '123456',
    canSubmit: true,
    resend: { label: 'Send a new code', restartKey: 'challenge-1', busy: true, locksStep: true, onResend: handlers.onResend },
    secondaryAction: otherFactor,
  }),
};

const adminOnly = (message: string): LoginScreenProps =>
  screen('Only an administrator can help', {
    kind: 'status',
    tone: 'info',
    infoIcon: 'info',
    message,
    primaryAction: { label: 'Ask an administrator', onClick: handlers.onAskAdmin },
    secondaryAction: { label: 'Back to login', onClick: handlers.onBack },
    testId: 'account-recovery-admin-only',
  });

export const SecondFactorNothing: Story = {
  args: adminOnly("Your account has a second factor, and we can't check it here. Ask an administrator for a recovery token."),
};

export const NoLoginLeft: Story = {
  args: adminOnly("This app needs a second factor that you can't set up here. Nothing was changed on your account."),
};

const setUp = (view: Partial<SetUpView> = {}, state: StateOverrides = {}): LoginScreenProps =>
  screen('Set up a new login', {
    kind: 'account-recovery',
    view: {
      step: 'set-up',
      methods: ['passkey', 'password'],
      advice: allAdvice,
      minutes: 10,
      onPasskey: handlers.onPasskey,
      onPassword: handlers.onPassword,
      onCancel: handlers.onCancel,
      ...view,
    },
    testId: 'account-recovery-set-up',
    ...state,
  });

/** Each button reports itself once. */
export const SetUp: Story = {
  args: setUp(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Create a passkey' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Set a password' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }));
    await expect(handlers.onPasskey).toHaveBeenCalledOnce();
    await expect(handlers.onPassword).toHaveBeenCalledOnce();
    await expect(handlers.onCancel).toHaveBeenCalledOnce();
  },
};

/** The words of the first step open in place, so the recovery goes on. */
export const SetUpAdviceOpen: Story = {
  args: setUp(),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'What to do instead' }));
    await expect(handlers.onCancel).not.toHaveBeenCalled();
  },
};

/** An app that fits none of the advice: the words of the first step open all the same. */
export const SetUpAdviceOpenPlain: Story = {
  args: setUp({ advice: { passkey: false, password: false, provider: false } }),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'What to do instead' }));
    await expect(handlers.onCancel).not.toHaveBeenCalled();
  },
};

export const SetUpPasskeyOnly: Story = {
  args: setUp({ methods: ['passkey'], advice: { passkey: true, password: false, provider: false } }),
};

export const SetUpPasswordOnly: Story = {
  args: setUp({ methods: ['password'], advice: { passkey: false, password: true, provider: false } }),
};

/** The app has a login form on another domain, and only a passkey can be set up. */
export const SetUpPasskeyForThisPage: Story = {
  args: setUp({ methods: ['passkey'], passkeyWorks: 'this-page' }),
};

/** The browser asks for the passkey. Cancel still works: a prompt can stay open for minutes. */
export const SetUpBusy: Story = { args: setUp({}, { busy: true }) };

export const SetUpPasskeyNotVerified: Story = {
  args: setUp(
    {},
    { error: 'This passkey did not check that it is you. Create one that asks for your fingerprint, face or PIN.' },
  ),
};

const passwordPolicy: PassflowPasswordPolicySettings = {
  restrict_min_password_length: true,
  min_password_length: 8,
  reject_compromised: true,
  enforce_password_strength: 'average',
  require_lowercase: true,
  require_uppercase: true,
  require_number: true,
  require_symbol: false,
};

export const Password: Story = {
  args: screen('Set a password', {
    kind: 'new-password',
    passwordPolicy,
    secondaryAction: { label: 'Back', onClick: handlers.onBack },
    testId: 'account-recovery-password',
    onSubmit: handlers.onSubmit,
  }),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Back' }));
    await expect(handlers.onBack).toHaveBeenCalledOnce();
  },
};

const done = (view: Partial<DoneView> = {}): LoginScreenProps =>
  screen('Your new login is ready', {
    kind: 'account-recovery',
    view: {
      step: 'done',
      setUp: 'passkey',
      removedLogins: ['passkey', 'password'],
      removedProviders: [],
      needsAuthenticator: false,
      onLogIn: handlers.onLogIn,
      ...view,
    },
    testId: 'account-recovery-done',
  });

export const DonePasskey: Story = {
  args: done(),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Log in' }));
    await expect(handlers.onLogIn).toHaveBeenCalledOnce();
  },
};

/** The account had no login that could be removed, so none is named. */
export const DoneNothingRemoved: Story = { args: done({ removedLogins: [] }) };

/** Every kind of login, the providers last, and a line for each provider. One without a known name has the general words. */
export const DoneProviderRemoved: Story = {
  args: done({
    removedLogins: ['passkey', 'security_key', 'password'],
    removedProviders: [{ name: 'Google' }, { name: 'Apple' }, {}],
  }),
};

export const DoneCodesLeft: Story = { args: done({ codesLeft: 6 }) };

export const DoneOneCodeLeft: Story = { args: done({ codesLeft: 1 }) };

export const DoneNoCodes: Story = { args: done({ setUp: 'password', needsAuthenticator: true }) };

export const Incomplete: Story = {
  args: screen('Your new login is saved', {
    kind: 'status',
    tone: 'info',
    infoIcon: 'info',
    message: 'Your new login method is saved, but an old one may still work. Contact the service.',
    primaryAction: { label: 'Log in', onClick: handlers.onLogIn },
    testId: 'account-recovery-incomplete',
  }),
};

export const Ended: Story = {
  args: screen('This recovery has ended', {
    kind: 'status',
    tone: 'info',
    infoIcon: 'info',
    message: 'Start again to get back into your account.',
    primaryAction: { label: 'Start again', onClick: handlers.onStartAgain },
    testId: 'account-recovery-ended',
  }),
};

/** A request to save the new login got no answer, so it may be saved. */
export const EndedAfterFinish: Story = {
  args: screen("We can't tell if your new login was saved", {
    kind: 'status',
    tone: 'info',
    infoIcon: 'info',
    message: 'Try to log in with it first. If that does not work, start again.',
    primaryAction: { label: 'Log in', onClick: handlers.onLogIn },
    secondaryAction: { label: 'Start again', onClick: handlers.onStartAgain },
    testId: 'account-recovery-ended',
  }),
};

/** After a person adds their first passkey. */
export const SaveCodesOffer: Story = {
  args: screen('Save your recovery codes', {
    kind: 'status',
    tone: 'info',
    infoIcon: 'info',
    message: 'If you lose your passkey, one of these codes helps you get back in. Each works once.',
    primaryAction: { label: 'Show my codes', onClick: handlers.onShowCodes },
    secondaryAction: { label: 'Not now', onClick: handlers.onNotNow },
    testId: 'recovery-codes-offer',
  }),
};

export const SaveCodes: Story = {
  args: screen(
    'Save your recovery codes',
    {
      kind: 'two-factor-recovery-codes',
      warning: "Save these codes. Each works once, and you won't see them again.",
      codes: ['ABCD-EFGH', 'JKMN-PQRS', 'TUVW-XYZ2', '3456-789A', 'BCDE-FGHJ', 'KMNP-QRST'],
      copyLabel: 'Copy',
      downloadLabel: 'Download',
      continueLabel: 'Continue',
      busyLabel: 'Continue',
      testId: 'two-factor-recovery-codes',
      onCopy: handlers.onCopy,
      onDownload: handlers.onDownload,
      onContinue: handlers.onContinue,
    },
    { subtitle: 'Use one if you lose your passkey.' },
  ),
};

/** The end of a password reset whose answer only confirms the new password: nobody is logged in. */
export const PasswordChanged: Story = {
  args: screen('Your password is changed', {
    kind: 'status',
    tone: 'success',
    message: 'Log in with your new password.',
    primaryAction: { label: 'Log in', onClick: handlers.onLogIn },
    testId: 'password-changed',
  }),
};

/** The password is changed, and the login that follows the reset was refused. */
export const PasswordChangedLoginRefused: Story = {
  args: screen('Your password is changed', {
    kind: 'status',
    tone: 'info',
    infoIcon: 'info',
    message: signInRefusedAfterResetMessage,
    primaryAction: { label: 'Log in', onClick: handlers.onLogIn },
    testId: 'password-changed-login-refused',
  }),
};
