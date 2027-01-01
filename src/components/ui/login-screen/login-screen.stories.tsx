import { type PassflowPasswordPolicySettings, Providers } from '@passflow/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { type FC, type ReactNode, useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { getTwoFactorEnrollmentScreenProps } from '@/components/flow/two-factor-verify/screen';
import {
  getTwoFactorRecoveryCodesScreen,
  getTwoFactorSetupCodeScreen,
  getTwoFactorSetupEnrolledScreen,
  getTwoFactorSetupReplaceStartScreen,
  getTwoFactorSetupStartScreen,
} from '@/components/form/two-factor-setup/setup-screen';
import type { TwoFactorEnrollmentScreen } from '@/hooks/use-two-factor-enrollment';
import {
  accountExistsErrorFrom,
  approvalAlreadyDecidedMessage,
  approvalApprovedMessage,
  approvalAttemptsMessage,
  approvalConnectionMessage,
  approvalDeniedMessage,
  approvalExpiredMessage,
  approvalInvalidMessage,
  approvalUnavailableMessage,
  authErrorFrom,
  authRedirectErrorFrom,
  deviceErrorOfType,
  invitationNotJoinedMessage,
  passwordlessLinkExpiredMessage,
  passwordlessSignInFailedMessage,
  passwordlessWaitCompletedMessage,
  passwordlessWaitDeniedMessage,
  requestOverMessage,
} from '@/utils';
import {
  authRedirectErrorMessage,
  continuationInvitationMessage,
  invitationLinkErrorMessage,
  setupErrorMessage,
  ssoLoginPageNotFoundMessage,
  twoFactorBackToSignInLabel,
  twoFactorRateLimitedMessage,
  twoFactorRecoverySubtitle,
  twoFactorSendFailedMessage,
  twoFactorSetupCodeChangedMessage,
  twoFactorSetupSavedNewCodeMessage,
  twoFactorSignInLabel,
  twoFactorSignInOverMessage,
  twoFactorTryAgainMessage,
  twoFactorWrongCodeMessage,
  twoFactorWrongRecoveryCodeMessage,
} from '@/utils/auth-error';
import { personChangedMessage, personSwitchedMessage } from '@/utils/same-person';
import { withProductFont } from '../../../../.storybook/variants';
import { installFakeAntiBotVendors } from '../anti-bot/fake-vendors';
import { Button } from '../button';
import { LoginScreen } from './login-screen';
import type {
  LoginConsentState,
  LoginCredentialsState,
  LoginEmailCodeState,
  LoginMethodConfig,
  LoginNewPasswordState,
  LoginPasswordlessApprovalFormState,
  LoginPasswordlessWaitingState,
  LoginScreenChrome,
  LoginScreenProps,
  LoginSsoState,
  LoginStatusState,
  LoginTwoFactorCodeState,
  LoginTwoFactorRecoveryCodesState,
} from './types';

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

const chrome = {
  title: 'Sign In to your account',
  subtitle: 'To Passflow by Madappgang',
  variant: 'sign-in',
};

const handlers = {
  onPassword: fn(),
  onPasswordless: fn(),
  onPasskey: fn(),
  onSecurityKey: fn(),
  onProvider: fn(),
  onReset: fn(),
  onApprove: fn(),
  onAcceptInvitation: fn(),
  onSwitchAccount: fn(),
  onCreateAccount: fn(),
  onCode: fn(),
  onRetry: fn(),
  onCancel: fn(),
  onToggleScope: fn(),
  onAllow: fn(),
  onDeny: fn(),
  onEmailCode: fn(),
  onResendCode: fn(),
  onLeaveEmailCode: fn(),
  onNewPassword: fn(),
  onBackToSignIn: fn(),
  onStartAgain: fn(),
  onReturnToApp: fn(),
  onResendLink: fn(),
  onApproveSignIn: fn(),
  onDenySignIn: fn(),
  onTwoFactorCodeChange: fn(),
  onTwoFactorSubmit: fn(),
  onTrustDevice: fn(),
  onUseRecoveryCode: fn(),
  onUseAuthenticator: fn(),
  onSetupStart: fn(),
  onSetupOther: fn(),
  onSetupCode: fn(),
  onCopyRecoveryCodes: fn(),
  onSavedRecoveryCodes: fn(),
  onSendSetupLink: fn(),
  onConnection: fn(),
};

type MethodOptions = {
  emailPassword?: boolean;
  emailOtp?: boolean;
  emailMagicLink?: boolean;
  usernamePassword?: boolean;
  phonePassword?: boolean;
  phoneOtp?: boolean;
  phoneMagicLink?: boolean;
  passkey?: boolean;
  providers?: Providers[];
};

const methods = ({
  emailPassword = false,
  emailOtp = false,
  emailMagicLink = false,
  usernamePassword = false,
  phonePassword = false,
  phoneOtp = false,
  phoneMagicLink = false,
  passkey = false,
  providers = [],
}: MethodOptions): LoginMethodConfig => {
  const identities: LoginMethodConfig['identities'] = [];
  const hasEmailOrUsername = emailPassword || emailOtp || emailMagicLink || usernamePassword;

  if (hasEmailOrUsername) {
    const label =
      usernamePassword && (emailPassword || emailOtp || emailMagicLink)
        ? 'Email or username'
        : usernamePassword
          ? 'Username'
          : 'Email';
    identities.push({
      id: 'email_or_username',
      label,
      selectLabel: label === 'Username' ? 'Use username' : 'Use email',
      requiredMessage: `${label} is required`,
      format: usernamePassword ? undefined : 'email',
      password: emailPassword || usernamePassword,
      passwordlessLabel: emailOtp ? 'email code' : emailMagicLink ? 'email link' : undefined,
    });
  }

  if (phonePassword || phoneOtp || phoneMagicLink) {
    identities.push({
      id: 'phone',
      label: 'Phone number',
      selectLabel: 'Use phone',
      requiredMessage: 'Phone number is required',
      password: phonePassword,
      passwordlessLabel: phoneOtp ? 'SMS code' : phoneMagicLink ? 'SMS link' : undefined,
    });
  }

  return { identities, passkey, providers };
};

const credentials = (
  methodsConfig: LoginMethodConfig,
  overrides: Partial<LoginCredentialsState> = {},
): LoginCredentialsState => ({
  kind: 'credentials',
  methods: methodsConfig,
  passwordPolicy,
  forgotPassword: { to: '/forgot-password' },
  footer: { prompt: "Don't have an account?", label: 'Sign Up', to: '/signup' },
  onPassword: handlers.onPassword,
  onPasswordless: handlers.onPasswordless,
  onPasskey: handlers.onPasskey,
  onProvider: handlers.onProvider,
  onReset: handlers.onReset,
  ...overrides,
});

const story = (state: LoginScreenProps['state'], storyChrome = chrome): LoginScreenProps => ({
  chrome: storyChrome,
  state,
});

const meta = {
  title: 'Components/LoginScreen',
  component: LoginScreen,
  tags: ['autodocs'],
  parameters: {
    controls: { disable: true },
  },
} satisfies Meta<typeof LoginScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DefaultSignIn: Story = {
  args: story(credentials(methods({ passkey: true, providers: [Providers.google] }))),
};

export const EmailAndPassword: Story = {
  args: story(credentials(methods({ emailPassword: true }))),
};

/** The app offers no password reset and no sign-up. */
export const SignInNoLinks: Story = {
  args: story(credentials(methods({ emailPassword: true }), { forgotPassword: undefined, footer: undefined })),
};

export const UsernameAndPassword: Story = {
  args: story(credentials(methods({ usernamePassword: true }))),
};

export const EmailOrUsernameAndPassword: Story = {
  args: story(credentials(methods({ emailPassword: true, usernamePassword: true }))),
};

export const PhoneAndPassword: Story = {
  args: story(credentials(methods({ phonePassword: true }))),
};

export const CreateAccount: Story = {
  args: story(
    credentials(methods({ emailPassword: true, emailMagicLink: true, phonePassword: true, phoneOtp: true, passkey: true }), {
      credentialPurpose: 'sign-up',
      primaryLabel: 'Sign Up',
      passwordlessLabelPrefix: 'Sign Up with',
      passkeyLabel: 'Sign Up with a Passkey',
      allowPasskeyToggle: true,
      forgotPassword: undefined,
      footer: { prompt: 'Already have an account?', label: 'Sign In', to: '/signin' },
    }),
    { title: 'Create your account', subtitle: 'For Passflow by Madappgang', variant: 'sign-in' },
  ),
};

const signUpClosed = (message: string): LoginScreenProps => ({
  chrome: { title: 'Registration not available', variant: 'sign-in' },
  state: {
    kind: 'status',
    tone: 'info',
    infoIcon: 'info',
    message,
    testId: 'sign-up-closed',
    link: { prompt: 'Already have an account?', label: 'Sign In', to: '/signin' },
  },
});

export const SignUpClosed: Story = {
  args: signUpClosed('Passflow by Madappgang is not accepting new registrations.'),
};

/** A long name without spaces wraps inside the card. */
export const SignUpClosedLongName: Story = {
  args: signUpClosed(`${'Acme'.repeat(20)} is not accepting new registrations.`),
};

/** The app's settings give no name. */
export const SignUpClosedWithoutName: Story = {
  args: signUpClosed('New registrations are not accepted here.'),
};

export const PhoneSignUp: Story = {
  args: story(
    credentials(methods({ phonePassword: true }), {
      credentialPurpose: 'sign-up',
      primaryLabel: 'Sign Up',
      forgotPassword: undefined,
      footer: { prompt: 'Already have an account?', label: 'Sign In', to: '/signin' },
    }),
    { title: 'Create your account', subtitle: 'For Passflow by Madappgang', variant: 'sign-in' },
  ),
};

export const PhonePasswordless: Story = {
  args: story(credentials(methods({ phoneOtp: true }))),
};

export const EmailOtpOnly: Story = {
  args: story(credentials(methods({ emailOtp: true }))),
};

export const EmailMagicLinkOnly: Story = {
  args: story(credentials(methods({ emailMagicLink: true }))),
};

export const PasswordAndPasswordless: Story = {
  args: story(credentials(methods({ emailPassword: true, emailMagicLink: true }))),
};

export const PasskeyOnly: Story = {
  args: story(credentials(methods({ passkey: true }))),
};

const passkeySignUp = (passkeyEmail: LoginCredentialsState['passkeyEmail'], overrides: Partial<LoginCredentialsState> = {}) =>
  story(
    credentials(methods({ passkey: true }), {
      credentialPurpose: 'sign-up',
      passkeyLabel: 'Sign Up with a Passkey',
      passkeyEmail,
      forgotPassword: undefined,
      footer: { prompt: 'Already have an account?', label: 'Sign In', to: '/signin' },
      ...overrides,
    }),
    { title: 'Create your account', subtitle: 'For Passflow by Madappgang', variant: 'sign-in' },
  );

/** The app needs a proven email, so a passkey sign-up asks for the address first. */
export const PasskeyOnlyEmailRequired: Story = {
  args: passkeySignUp('required'),
};

/** The button pressed with an empty field: the message shows, and no passkey is made. */
export const PasskeyOnlyEmailRequiredError: Story = {
  args: passkeySignUp('required'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Sign Up with a Passkey' }));
    await expect(await canvas.findByText('Email is required')).toBeVisible();
    await expect(handlers.onPasskey).not.toHaveBeenCalled();
  },
};

/** An invited person may leave the field empty. */
export const PasskeyOnlyEmailOptional: Story = {
  args: passkeySignUp('optional'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Sign Up with a Passkey' }));
    await waitFor(() => expect(handlers.onPasskey).toHaveBeenCalledWith(expect.objectContaining({ emailOrUsername: '' })));
  },
};

/** Every scope is off: the passkey button is locked, and Enter in the email field starts nothing either. */
export const PasskeyOnlyEmailNoScopeOn: Story = {
  args: passkeySignUp('required', {
    notice: {
      choices: {
        scopes: [{ scope: 'email', label: 'Email address', granted: false }],
        noScopeOn: true,
        onToggleScope: handlers.onToggleScope,
      },
    },
  }),
};

export const MixedMethods: Story = {
  args: story(
    credentials(
      methods({
        emailPassword: true,
        emailMagicLink: true,
        phonePassword: true,
        phoneOtp: true,
        passkey: true,
      }),
      { allowPasskeyToggle: true },
    ),
  ),
};

export const ForcedPasskeyExperience: Story = {
  args: story(
    credentials(methods({ emailPassword: true, emailMagicLink: true, passkey: true }), {
      allowPasskeyToggle: true,
      forcePasskey: true,
    }),
  ),
};

export const OneProvider: Story = {
  args: story(credentials(methods({ providers: [Providers.google] }))),
};

export const TwoProviders: Story = {
  args: story(credentials(methods({ providers: [Providers.google, Providers.facebook] }))),
};

export const CredentialsWithProviders: Story = {
  args: story(credentials(methods({ emailPassword: true, providers: [Providers.google, Providers.facebook] }))),
};

export const Submitting: Story = {
  args: story(
    credentials(methods({ emailPassword: true, emailMagicLink: true, passkey: true }), {
      allowPasskeyToggle: true,
      busy: true,
      primaryLabel: 'Signing in…',
    }),
  ),
};

/** A `human_only` app with the built-in check: the sign-in is busy while core solves the proof of work. */
export const CredentialsHumanOnlyCheckingBrowser: Story = {
  name: 'Credentials Human Only Checking Browser',
  args: {
    ...story(
      credentials(methods({ emailPassword: true }), {
        busy: true,
        primaryLabel: 'Signing in…',
      }),
    ),
    antiBot: { provider: 'builtin', solving: true },
  },
};

/** Installs fake vendor globals once, before the check below it mounts its widget: the catalog makes no vendor request. */
const FakeAntiBotVendors: FC<{ children: ReactNode }> = ({ children }) => {
  useState(() => installFakeAntiBotVendors());
  return children;
};

/** A `human_only` app with Turnstile: the widget's container follows the form (a fake Turnstile marks it here). */
export const CredentialsHumanOnlyTurnstile: Story = {
  name: 'Credentials Human Only Turnstile',
  args: {
    ...story(credentials(methods({ emailPassword: true }))),
    antiBot: { provider: 'turnstile', siteKey: 'turnstile-site-key', onReady: fn() },
  },
  decorators: [
    (Story) => (
      <FakeAntiBotVendors>
        <Story />
      </FakeAntiBotVendors>
    ),
  ],
};

/** While a sign-in is in flight, every control but the spinning button is disabled: fields, links and social buttons. */
export const SubmittingWithProviders: Story = {
  args: story(
    credentials(methods({ emailPassword: true, passkey: true, providers: [Providers.google, Providers.facebook] }), {
      busy: true,
      primaryLabel: 'Signing in…',
    }),
  ),
};

/** A Google sign-in is in flight: the Google button spins, and every other control is disabled. */
export const CredentialsGooglePending: Story = {
  args: story(
    credentials(methods({ emailPassword: true, providers: [Providers.google, Providers.facebook] }), {
      pendingProvider: Providers.google,
    }),
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Google' })).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: 'Facebook' })).toBeDisabled();
    await expect(canvas.getByLabelText('Email')).toBeDisabled();
  },
};

/** A form with providers only: the form's error above the providers, the link to sign up under them. */
export const ProvidersOnlyWithError: Story = {
  args: story(
    credentials(methods({ providers: [Providers.google] }), {
      error: {
        message: "We couldn't sign you in with Google. Try again or use another sign-in method.",
        scope: 'form',
      },
    }),
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent("We couldn't sign you in with Google.");
  },
};

/**
 * The passkey button starts a request and Cancel ends it. "Start a request without a press" stands in for a sign-in
 * the form did not start, such as an agent tool's: its spinner goes on the form's first action.
 */
const CredentialsBusyPlayground: FC = () => {
  const [busy, setBusy] = useState(false);

  return (
    <>
      <LoginScreen
        chrome={chrome}
        state={credentials(methods({ emailPassword: true, passkey: true }), {
          busy,
          onPasskey: () => setBusy(true),
          onCancel: () => setBusy(false),
        })}
      />
      <Button size='small' variant='link' type='button' disabled={busy} onClick={() => setBusy(true)}>
        Start a request without a press
      </Button>
    </>
  );
};

export const CredentialsBusyInteractive: Story = {
  args: story(credentials(methods({ emailPassword: true, passkey: true }))),
  decorators: [withProductFont],
  render: () => <CredentialsBusyPlayground />,
};

export const SubmittingPasskey: Story = {
  args: story(
    credentials(methods({ emailPassword: true, emailMagicLink: true, passkey: true }), {
      allowPasskeyToggle: true,
      forcePasskey: true,
      busy: true,
      primaryLabel: 'Signing in…',
      onCancel: handlers.onCancel,
    }),
  ),
};

/** The security-key button: disabled until an identifier is typed, then it checks the field and calls back. */
export const SecurityKeySignIn: Story = {
  args: story(credentials(methods({ emailPassword: true, passkey: true }), { onSecurityKey: handlers.onSecurityKey })),
};

export const SecurityKeyReady: Story = {
  args: story(credentials(methods({ emailPassword: true, passkey: true }), { onSecurityKey: handlers.onSecurityKey })),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: 'Sign In with a Security Key' });
    await expect(button).toBeDisabled();
    await userEvent.type(canvas.getByLabelText('Email'), 'jack@example.com');
    await expect(button).toBeEnabled();
  },
};

export const SecurityKeyPhone: Story = {
  args: story(credentials(methods({ phonePassword: true, passkey: true }), { onSecurityKey: handlers.onSecurityKey })),
};

export const SecurityKeySignUp: Story = {
  args: story(
    credentials(methods({ emailPassword: true, emailMagicLink: true, passkey: true }), {
      credentialPurpose: 'sign-up',
      primaryLabel: 'Sign Up',
      passwordlessLabelPrefix: 'Sign Up with',
      passkeyLabel: 'Sign Up with a Passkey',
      securityKeyLabel: 'Sign Up with a Security Key',
      onSecurityKey: handlers.onSecurityKey,
      allowPasskeyToggle: true,
      forgotPassword: undefined,
      footer: { prompt: 'Already have an account?', label: 'Sign In', to: '/signin' },
    }),
    { title: 'Create your account', subtitle: 'For Passflow by Madappgang', variant: 'sign-in' },
  ),
};

/** Pressing the security-key button starts a request: its spinner shows and every other control is disabled. */
const SecurityKeyBusyPlayground: FC = () => {
  const [busy, setBusy] = useState(false);

  return (
    <LoginScreen
      chrome={chrome}
      state={credentials(methods({ emailPassword: true, passkey: true }), {
        busy,
        onSecurityKey: () => setBusy(true),
      })}
    />
  );
};

export const SubmittingSecurityKey: Story = {
  args: story(credentials(methods({ emailPassword: true, passkey: true }))),
  render: () => <SecurityKeyBusyPlayground />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('Email'), 'jack@example.com');
    await userEvent.click(canvas.getByRole('button', { name: 'Sign In with a Security Key' }));
    await expect(canvas.getByRole('button', { name: 'Sign In with a Passkey' })).toBeDisabled();
  },
};

export const SecurityKeyError: Story = {
  args: story(
    credentials(methods({ emailPassword: true, passkey: true }), {
      onSecurityKey: handlers.onSecurityKey,
      error: authErrorFrom(new Error('The operation either timed out or was not allowed.'), 'sign-in', 'security-key'),
    }),
  ),
};

export const ServerError: Story = {
  args: story(
    credentials(methods({ emailPassword: true }), {
      error: { message: deviceErrorOfType('bad_credentials').message, scope: 'credentials' },
    }),
  ),
};

/** The server cannot read the address: the field is marked until the next edit. */
export const RefusedAddress: Story = {
  args: story(
    credentials(methods({ emailPassword: true }), {
      error: { message: 'Invalid email', scope: 'identity' },
    }),
  ),
};

/** A redirect came back with an error: its message stands on the form, and the form stays usable. */
export const UrlErrorOnForm: Story = {
  args: story(
    credentials(methods({ emailPassword: true, providers: [Providers.google] }), {
      error: { message: authRedirectErrorMessage, scope: 'form' },
    }),
  ),
};

/** The same, for a sign-in that started from an invitation. */
export const InvitationNotJoined: Story = {
  args: story(
    credentials(methods({ emailPassword: true, providers: [Providers.google] }), {
      error: { message: invitationNotJoinedMessage, scope: 'form' },
    }),
  ),
};

export const GeneralError: Story = {
  args: story(
    {
      kind: 'general-error',
      message: 'Network Error',
      onAction: handlers.onRetry,
    },
    { title: '' },
  ),
};

/** An error the user cannot leave: no button. */
export const GeneralErrorWithoutAction: Story = {
  args: story({ kind: 'general-error', message: setupErrorMessage }, { title: '' }),
};

export const ValidationError: Story = {
  args: story(credentials(methods({ emailPassword: true }))),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const email = canvas.getByLabelText('Email');
    await userEvent.type(email, 'a');
    await userEvent.clear(email);
    await userEvent.tab();
    await expect(canvas.getByText('Email is required')).toBeVisible();
  },
};

/** A half-typed address while the field still has focus: no error until the user leaves it. */
export const EmailBeingTyped: Story = {
  args: story(credentials(methods({ emailPassword: true }))),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const email = canvas.getByLabelText('Email');
    await userEvent.type(email, 'jack');
    await expect(email).toHaveFocus();
    await expect(canvas.queryByText('Invalid email')).toBeNull();
  },
};

export const DarkTheme: Story = {
  args: story(credentials(methods({ emailPassword: true, emailMagicLink: true, passkey: true }))),
  globals: { theme: 'Dark' },
};

const customLogo =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="96" height="28" viewBox="0 0 96 28"%3E%3Crect width="96" height="28" rx="6" fill="%237447eb"/%3E%3Ctext x="48" y="19" text-anchor="middle" font-family="Arial" font-size="12" fill="white"%3EACME%3C/text%3E%3C/svg%3E';

export const CustomBrand: Story = {
  args: story(credentials(methods({ emailPassword: true, passkey: true })), {
    ...chrome,
    subtitle: 'Continue to ACME',
    customLogo,
    customLogoAlt: 'ACME logo',
    customCss: '.passflow-form-title { letter-spacing: 0.04em; text-transform: uppercase; }',
    removeBranding: true,
  }),
  globals: { theme: 'Brand' },
};

export const MobileViewport: Story = {
  args: story(credentials(methods({ emailPassword: true, emailMagicLink: true, passkey: true }))),
  parameters: { viewport: { defaultViewport: 'mobile' } },
};

export const InvitationSignIn: Story = {
  args: story(credentials(methods({ emailPassword: true, emailMagicLink: true, passkey: true })), {
    title: 'Sign in to join My Workspace.',
    subtitle: 'Alex Morgan invited you. Signing in accepts the invitation.',
    variant: 'sign-in',
  }),
};

export const InvitationCreateAccount: Story = {
  args: story(
    credentials(methods({ emailPassword: true, emailMagicLink: true, passkey: true }), {
      credentialPurpose: 'sign-up',
      primaryLabel: 'Sign Up',
      passwordlessLabelPrefix: 'Sign Up with',
      passkeyLabel: 'Sign Up with a Passkey',
      allowPasskeyToggle: true,
      forgotPassword: undefined,
      footer: { prompt: 'Already have an account?', label: 'Sign In', to: '/signin' },
    }),
    {
      title: 'Create your account to join My Workspace.',
      subtitle: 'Alex Morgan invited you. Creating your account accepts the invitation.',
      variant: 'sign-in',
    },
  ),
};

const invitationChrome = {
  title: "You've been invited to join My Workspace.",
  subtitle: 'Review the invitation before continuing.',
};
const invitationState = {
  kind: 'invitation' as const,
  identity: 'test+1@test.com',
  inviterName: 'Alex Morgan',
  testId: 'invitation-join',
  acceptTestId: 'invitation-accept',
  onAccept: handlers.onAcceptInvitation,
  onSwitchAccount: handlers.onSwitchAccount,
  onCreateAccount: handlers.onCreateAccount,
};

export const InvitationSignedIn: Story = {
  args: story(invitationState, invitationChrome),
};

/** The app offers no sign-up. */
export const InvitationNoSignUp: Story = {
  args: story({ ...invitationState, onCreateAccount: undefined }, invitationChrome),
};

/** The session does not name its person: the line about who is signed in is left out. */
export const InvitationWithoutIdentity: Story = {
  args: story({ ...invitationState, identity: undefined, withoutIdentity: true }, invitationChrome),
};

// 100 characters with no place to break.
const longAccount = `${'maximilian'.repeat(8)}longname@example.com`;

/** The session names its person. */
export const InvitationAccount: Story = {
  args: story({ ...invitationState, identity: 'maria@example.com' }, invitationChrome),
};

/** A long account wraps inside the card, whole. */
export const InvitationLongAccount: Story = {
  args: story({ ...invitationState, identity: longAccount }, invitationChrome),
};

export const InvitationAccepting: Story = {
  args: story({ ...invitationState, busy: true }, invitationChrome),
};

export const InvitationError: Story = {
  args: story(
    {
      ...invitationState,
      error: "We couldn't accept this invitation. Try again.",
    },
    invitationChrome,
  ),
};

/** The session could not be read, or does not name the person signed in now: nothing was joined. */
export const InvitationPersonChanged: Story = {
  args: story({ ...invitationState, personChanged: true, error: personChangedMessage }, invitationChrome),
};

/** Accept found another person signed in: the screen names them, and the next Accept joins them. */
export const InvitationPersonSwitched: Story = {
  args: story({ ...invitationState, identity: 'maria@example.com', error: personSwitchedMessage }, invitationChrome),
};

const deviceMethods = methods({ emailPassword: true, passkey: true });
const deviceNotice = {
  code: 'WDJB-MJHT',
};
const deviceConsentChrome = {
  title: 'Approve sign-in to Passflow CLI',
  titleTestId: 'device-consent-app-name',
  subtitle: 'Continue only if this code matches your terminal.',
  variant: 'sign-in' as const,
};
const deviceFullLoginChrome = {
  title: 'Sign in to approve Passflow CLI',
  titleTestId: 'device-consent-app-name',
  subtitle: 'Continue only if this code matches your terminal.',
  variant: 'sign-in' as const,
};
const deviceApprovalChrome = {
  title: 'Approve sign-in to Passflow CLI',
  titleTestId: 'device-consent-app-name',
  subtitle: 'Approve only if this code matches your terminal.',
};

export const DeviceCodeEntry: Story = {
  args: story(
    {
      kind: 'code-entry',
      onSubmit: handlers.onCode,
    },
    { title: 'Enter the code', subtitle: 'Type the code shown on your device.' },
  ),
};

export const DeviceCodeEntryBusy: Story = {
  args: story(
    {
      kind: 'code-entry',
      initialCode: 'WDJB-MJHT',
      busy: true,
      onSubmit: handlers.onCode,
    },
    { title: 'Enter the code', subtitle: 'Type the code shown on your device.' },
  ),
};

export const DeviceCodeEntryInvalid: Story = {
  args: story(
    {
      kind: 'code-entry',
      error: deviceErrorOfType('code_invalid').message,
      onSubmit: handlers.onCode,
    },
    { title: 'Enter the code', subtitle: 'Type the code shown on your device.' },
  ),
};

export const DeviceConsent: Story = {
  args: story(
    credentials(deviceMethods, {
      notice: deviceNotice,
      actionWidth: 'card',
      primaryLabel: 'Approve',
      passkeyLabel: 'Approve with a Passkey',
      footer: undefined,
      forgotPassword: undefined,
      onPasswordless: undefined,
      onProvider: undefined,
    }),
    deviceConsentChrome,
  ),
};

export const DeviceConsentWorking: Story = {
  args: story(
    credentials(deviceMethods, {
      notice: deviceNotice,
      actionWidth: 'card',
      primaryLabel: 'Approving…',
      passkeyLabel: 'Approve with a Passkey',
      busy: true,
      footer: undefined,
      forgotPassword: undefined,
      onPasswordless: undefined,
      onProvider: undefined,
    }),
    deviceConsentChrome,
  ),
};

export const DeviceConsentError: Story = {
  args: story(
    credentials(deviceMethods, {
      notice: deviceNotice,
      actionWidth: 'card',
      primaryLabel: 'Approve',
      passkeyLabel: 'Approve with a Passkey',
      error: { message: deviceErrorOfType('bad_credentials').message, scope: 'credentials' },
      footer: undefined,
      forgotPassword: undefined,
      onPasswordless: undefined,
      onProvider: undefined,
    }),
    deviceConsentChrome,
  ),
};

export const DeviceFullLogin: Story = {
  args: story(
    credentials(deviceMethods, {
      notice: deviceNotice,
      actionWidth: 'card',
      footer: undefined,
      forgotPassword: undefined,
      onPasswordless: undefined,
      onProvider: undefined,
    }),
    deviceFullLoginChrome,
  ),
};

export const DeviceFullLoginError: Story = {
  args: story(
    credentials(deviceMethods, {
      notice: deviceNotice,
      actionWidth: 'card',
      error: { message: deviceErrorOfType('bad_credentials').message, scope: 'credentials' },
      footer: undefined,
      forgotPassword: undefined,
      onPasswordless: undefined,
      onProvider: undefined,
    }),
    deviceFullLoginChrome,
  ),
};

export const DeviceFullLoginSignedIn: Story = {
  args: story(
    {
      kind: 'device-approval',
      code: 'WDJB-MJHT',
      identity: 'jack@example.com',
      testId: 'device-full-login-approval',
      actionTestId: 'device-confirm',
      onApprove: handlers.onApprove,
    },
    deviceApprovalChrome,
  ),
};

export const DeviceFullLoginApproving: Story = {
  args: story(
    {
      kind: 'device-approval',
      code: 'WDJB-MJHT',
      identity: 'jack@example.com',
      busy: true,
      testId: 'device-full-login-approval',
      actionTestId: 'device-confirm',
      onApprove: handlers.onApprove,
    },
    deviceApprovalChrome,
  ),
};

const deviceSecondFactorChrome = {
  title: 'Two-Factor Authentication',
  subtitle: 'One more step to approve Passflow CLI.',
};

const deviceSecondFactor = {
  kind: 'second-factor',
  methods: ['totp', 'recovery_codes'],
  totpDigits: 6,
  identity: 'jack@example.com',
  testId: 'device-second-factor',
  onSubmit: handlers.onCode,
} satisfies LoginScreenProps['state'];

/** The server said the code has six digits: one box per digit, and the last digit submits. */
export const DeviceSecondFactor: Story = {
  args: story(deviceSecondFactor, deviceSecondFactorChrome),
};

export const DeviceSecondFactorEightDigits: Story = {
  args: story({ ...deviceSecondFactor, totpDigits: 8 }, deviceSecondFactorChrome),
};

/** The server did not say how long the code is: a text field that takes up to eight digits, and Verify submits. */
export const DeviceSecondFactorLengthUnknown: Story = {
  args: story({ ...deviceSecondFactor, totpDigits: undefined }, deviceSecondFactorChrome),
};

/** One factor on offer: no link to another. */
export const DeviceSecondFactorRecoveryOnly: Story = {
  args: story({ ...deviceSecondFactor, methods: ['recovery_codes'] }, deviceSecondFactorChrome),
};

export const DeviceSecondFactorChecking: Story = {
  args: story({ ...deviceSecondFactor, busy: true }, deviceSecondFactorChrome),
};

export const DeviceSecondFactorInvalid: Story = {
  args: story({ ...deviceSecondFactor, error: deviceErrorOfType('second_factor_invalid').message }, deviceSecondFactorChrome),
};

export const DevicePasskeyWaiting: Story = {
  args: story(
    {
      kind: 'passkey-progress',
      working: true,
      message: 'Waiting for your passkey…',
    },
    { title: 'Sign in to Passflow CLI', subtitle: 'Use your passkey to finish signing in.' },
  ),
};

export const DevicePasskeyRecoverableError: Story = {
  args: story(
    {
      kind: 'passkey-progress',
      working: false,
      message: 'Sign-in stopped.',
      error: deviceErrorOfType('passkey_failed').message,
      recoverable: true,
      onRetry: handlers.onRetry,
    },
    { title: 'Sign in to Passflow CLI', subtitle: 'Use your passkey to finish signing in.' },
  ),
};

export const DevicePasskeyUnsupported: Story = {
  args: story(
    {
      kind: 'passkey-progress',
      working: false,
      message: 'Sign-in stopped.',
      error: deviceErrorOfType('passkey_unsupported').message,
      recoverable: false,
    },
    { title: 'Sign in to Passflow CLI', subtitle: 'Use your passkey to finish signing in.' },
  ),
};

export const DeviceModeDisabled: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'disabled',
      message: deviceErrorOfType('mode_disabled').message,
    },
    { title: 'Sign-in stopped' },
  ),
};

export const DeviceFailedRecoverable: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'error',
      message: deviceErrorOfType('offline').message,
      recoverable: true,
      onRetry: handlers.onRetry,
    },
    { title: 'Sign-in stopped' },
  ),
};

export const DeviceFailedTerminal: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'error',
      message: deviceErrorOfType('code_expired').message,
    },
    { title: 'Sign-in stopped' },
  ),
};

export const DeviceApproved: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'success',
      message: 'You can close this page.',
    },
    { title: "You're signed in to Passflow CLI", subtitle: 'Go back to your terminal.' },
  ),
};

const cliChrome = {
  title: 'Sign in to Passflow CLI',
  subtitle: 'This sign-in was started in your terminal.',
};

export const CLIAuthLoading: Story = {
  args: story(
    {
      kind: 'passkey-progress',
      working: true,
      message: 'Loading…',
    },
    cliChrome,
  ),
};

export const CLIAuthPending: Story = {
  args: story(
    {
      kind: 'passkey-progress',
      working: false,
      message: 'Use your passkey to finish signing in.',
      actionLabel: 'Sign In with a Passkey',
      onAction: handlers.onRetry,
    },
    cliChrome,
  ),
};

export const CLIAuthenticating: Story = {
  args: story(
    {
      kind: 'passkey-progress',
      working: true,
      message: 'Waiting for your passkey…',
    },
    cliChrome,
  ),
};

export const CLIAuthCompleted: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'success',
      message: 'You can close this page.',
    },
    { title: "You're signed in to Passflow CLI", subtitle: 'Go back to your terminal.' },
  ),
};

export const CLIAuthExpired: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'disabled',
      message: 'Start again in your terminal.',
    },
    { title: 'This sign-in expired' },
  ),
};

export const CLIAuthFailed: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'error',
      message: "The passkey didn't work. Start again in your terminal.",
    },
    { title: 'Sign-in stopped' },
  ),
};

const consentChrome = {
  title: 'Allow Acme Notes to access your account?',
  subtitle: 'Choose what this service may use, then allow or deny.',
};

const consentScopes: LoginConsentState['scopes'] = [
  {
    scope: 'openid',
    label: 'Verify your identity',
    description: 'Confirm who you are using your Passflow account.',
    granted: true,
  },
  { scope: 'profile', label: 'View your profile', description: 'Your name and profile picture.', granted: true },
  { scope: 'email', label: 'View your email address', description: 'The email address on your account.', granted: true },
  { scope: 'offline_access', label: 'Stay signed in', granted: true },
];

const consent = (overrides: Partial<LoginConsentState> = {}): LoginConsentState => ({
  kind: 'consent',
  appName: 'Acme Notes',
  scopes: consentScopes,
  testId: 'consent-screen',
  allowTestId: 'consent-allow',
  denyTestId: 'consent-deny',
  appNameTestId: 'consent-app-name',
  onToggleScope: handlers.onToggleScope,
  onAllow: handlers.onAllow,
  onDeny: handlers.onDeny,
  ...overrides,
});

// A 64px brand-coloured square: stands in for an application's own logo without a network request.
const consentLogo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64'%3E%3Crect width='64' height='64' rx='14' fill='%232563eb'/%3E%3C/svg%3E";

export const ConsentDefault: Story = {
  args: story(consent(), consentChrome),
};

/** The server names the signed-in account. */
export const ConsentAccount: Story = {
  args: story(consent(), { ...consentChrome, account: { prompt: 'Signed in as', hint: 'maria@example.com' } }),
};

/** A long account wraps under the subtitle, whole. */
export const ConsentLongAccount: Story = {
  args: story(consent(), { ...consentChrome, account: { prompt: 'Signed in as', hint: longAccount } }),
};

export const ConsentScopeSwitchedOff: Story = {
  args: story(
    consent({ scopes: consentScopes.map((item) => ({ ...item, granted: item.scope !== 'profile' })) }),
    consentChrome,
  ),
};

export const ConsentNoScopes: Story = {
  args: story(consent({ scopes: [] }), consentChrome),
};

export const ConsentBusy: Story = {
  args: story(consent({ busy: true }), consentChrome),
};

export const ConsentError: Story = {
  args: story(consent({ error: 'Could not submit your decision. Please try again.' }), consentChrome),
};

export const ConsentAppLogo: Story = {
  args: story(consent(), { ...consentChrome, customLogo: consentLogo, customLogoAlt: 'Acme Notes logo' }),
};

// The static stories above fix `granted`; this one owns it, so the switches can actually be driven.
const ConsentPlayground: FC = () => {
  const [granted, setGranted] = useState(() => new Set(consentScopes.map((item) => item.scope)));

  return (
    <LoginScreen
      chrome={consentChrome}
      state={consent({
        scopes: consentScopes.map((item) => ({ ...item, granted: granted.has(item.scope) })),
        onToggleScope: (scope) =>
          setGranted((previous) => {
            const next = new Set(previous);
            if (next.has(scope)) next.delete(scope);
            else next.add(scope);
            return next;
          }),
      })}
    />
  );
};

export const ConsentInteractive: Story = {
  args: story(consent(), consentChrome),
  render: () => <ConsentPlayground />,
};

// The emailed verification code step: sign-up, sign-in and reset-password all show it
// when the server holds the request until the email address is proven.

const emailCodeChrome: LoginScreenChrome = {
  title: 'Check your email',
  subtitle: 'Enter the code to finish creating your account',
};

const emailCodeMessage = 'We sent a code to a***@example.com.';

const emailCode = (overrides: Partial<LoginEmailCodeState> = {}): LoginEmailCodeState => ({
  kind: 'email-code',
  message: emailCodeMessage,
  resend: { cooldownSeconds: 30, restartKey: 'challenge-1', onResend: handlers.onResendCode },
  secondaryAction: { label: 'Use a different email', onClick: handlers.onLeaveEmailCode },
  testId: 'email-code-step',
  onSubmit: handlers.onEmailCode,
  ...overrides,
});

const codeField = (canvasElement: HTMLElement) => within(canvasElement).getByRole('textbox', { name: emailCodeMessage });

/** The code was just sent: Resend counts down; six digits submit by themselves. */
export const EmailCodeEntry: Story = {
  args: story(emailCode(), emailCodeChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Resend code' })).toHaveAttribute('aria-disabled', 'true');
    await expect(canvas.getByRole('button', { name: 'Verify' })).toBeDisabled();
    await userEvent.type(codeField(canvasElement), '123456');
    await expect(handlers.onEmailCode).toHaveBeenCalledWith('123456');
  },
};

/** The cooldown is over: Resend can be pressed, and counts down again after it is. */
export const EmailCodeResendReady: Story = {
  args: story(
    emailCode({ resend: { cooldownSeconds: 0, restartKey: 'challenge-1', onResend: handlers.onResendCode } }),
    emailCodeChrome,
  ),
  play: async ({ canvasElement }) => {
    const resend = within(canvasElement).getByRole('button', { name: 'Resend code' });
    await expect(resend).toHaveAttribute('aria-disabled', 'false');
    await userEvent.click(resend);
    await expect(handlers.onResendCode).toHaveBeenCalledTimes(1);
  },
};

/** A new code is being requested. */
export const EmailCodeResending: Story = {
  args: story(
    emailCode({ resend: { cooldownSeconds: 0, busy: true, restartKey: 'challenge-1', onResend: handlers.onResendCode } }),
    emailCodeChrome,
  ),
};

/** The code is being checked: the code, Resend and the way back are all locked. */
export const EmailCodeVerifying: Story = {
  args: story(emailCode({ busy: true }), emailCodeChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(codeField(canvasElement)).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Verifying…' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Resend code' })).toHaveAttribute('aria-disabled', 'true');
    await expect(canvas.getByRole('button', { name: 'Use a different email' })).toBeDisabled();
  },
};

/** The server rejected the code: its message is shown and the boxes are empty for the next try. */
export const EmailCodeWrongCode: Story = {
  args: story(emailCode({ error: 'The code you entered is incorrect. Please check it and try again.' }), emailCodeChrome),
  play: async ({ canvasElement }) => {
    const field = codeField(canvasElement);
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveValue('');
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'The code you entered is incorrect. Please check it and try again.',
    );
  },
};

/** Too many codes were asked for: the server's message, and Resend counts down again. */
export const EmailCodeRateLimited: Story = {
  args: story(
    emailCode({ error: 'Too many verification codes were requested. Please wait a few minutes and try again.' }),
    emailCodeChrome,
  ),
};

/** The reset-password step: the code cannot be sent again, so there is no Resend, only the way back. */
export const EmailCodeNoResend: Story = {
  args: story(
    emailCode({
      resend: undefined,
      secondaryAction: { label: 'Back to sign in', onClick: handlers.onBackToSignIn },
    }),
    {
      title: 'Verify your email',
      subtitle: 'Your password was changed. Enter the code to sign in.',
      variant: 'reset-password',
    },
  ),
};

export const EmailCodeDarkTheme: Story = {
  args: story(emailCode(), emailCodeChrome),
  globals: { theme: 'Dark' },
};

/** The server sent a link instead of a code: a neutral notice and the way back, nothing to type. */
export const CheckYourEmail: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'info',
      message: 'We sent a link to a***@example.com. Follow it to choose your password and finish signing up.',
      primaryAction: { label: 'Back to sign up', onClick: handlers.onLeaveEmailCode },
    },
    { title: 'Check your email' },
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('We sent a link to a***@example.com.');
    await expect(canvas.queryByRole('textbox')).toBeNull();
  },
};

const resetChrome: LoginScreenChrome = {
  title: 'Reset password',
  subtitle: 'Let’s get you back in.',
  variant: 'reset-password',
};

const newPassword = (overrides: Partial<LoginNewPasswordState> = {}): LoginNewPasswordState => ({
  kind: 'new-password',
  passwordPolicy,
  testId: 'new-password',
  onSubmit: handlers.onNewPassword,
  ...overrides,
});

/** A new password, checked against the policy as it is typed. */
export const NewPassword: Story = {
  args: story(newPassword(), resetChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('New password'), 'Str0ngPassword');
    await userEvent.click(canvas.getByRole('button', { name: 'Save new password' }));
    await expect(handlers.onNewPassword).toHaveBeenCalledWith('Str0ngPassword');
  },
};

/** The password does not meet the policy yet: the list says what is missing and Save stays locked. */
export const NewPasswordInvalid: Story = {
  args: story(newPassword(), resetChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('New password'), 'short');
    await expect(canvas.getByRole('button', { name: 'Save new password' })).toBeDisabled();
  },
};

/** The server refused the password: its message, next to the field. */
export const NewPasswordError: Story = {
  args: story(newPassword({ error: 'This reset link has expired. Ask for a new one.' }), resetChrome),
};

export const NewPasswordSaving: Story = {
  args: story(newPassword({ busy: true }), resetChrome),
};

const createAccountPassword = (error?: string) =>
  story(newPassword({ hint: 'Choose a password to finish creating your account.', submitLabel: 'Create account', error }), {
    title: 'Create your password',
    subtitle: 'Finish creating your account',
    variant: 'reset-password',
  });

/** The link from a sign-up that ran out of codes: choosing the password creates the account. */
export const CreateAccountPassword: Story = {
  args: createAccountPassword(),
};

/** The app takes invited people only, and the server refused the new account. */
export const CreateAccountPasswordInvitationOnly: Story = {
  args: createAccountPassword(continuationInvitationMessage),
};

const refusedParent = (id: string) =>
  story(
    credentials(methods({ emailPassword: true }), {
      error: authErrorFrom({ id, message: 'server text' }, 'sign-in', 'password'),
      onStartAgain: handlers.onStartAgain,
    }),
  );

/** The parent challenge this form belongs to has expired: only starting again can help, so the fields stay neutral. */
export const RefusedParentExpired: Story = {
  args: refusedParent('error.auth.flow.parent.expired'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Start again' }));
    await expect(handlers.onStartAgain).toHaveBeenCalled();
  },
};

export const RefusedParentNotFound: Story = {
  args: refusedParent('error.auth.flow.parent.not.found'),
};

export const RefusedParentCompleted: Story = {
  args: refusedParent('error.auth.flow.parent.completed'),
};

/** The alert's other site: a passkey-only form. */
export const RefusedParentPasskeyOnly: Story = {
  args: story(
    credentials(methods({ passkey: true }), {
      error: authErrorFrom({ id: 'error.auth.flow.parent.expired', message: 'server text' }, 'sign-in', 'passkey'),
      onStartAgain: handlers.onStartAgain,
    }),
  ),
};

const requestOver = (
  id: Parameters<typeof requestOverMessage>[0],
  action: { label: string; canReturn: boolean } = { label: 'Start again', canReturn: false },
) =>
  story(
    {
      kind: 'status',
      tone: 'error',
      message: requestOverMessage(id, action.canReturn),
      primaryAction: { label: action.label, onClick: action.canReturn ? handlers.onReturnToApp : handlers.onStartAgain },
    },
    { title: 'Sign-in not completed' },
  );

/** The page was opened with a request that is over, and the server sent the app's address: the button leads there. */
export const RequestOverReturn: Story = {
  args: requestOver('error.auth.flow.parent.expired', { label: 'Return to Acme Portal', canReturn: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Return to Acme Portal' }));
    await expect(handlers.onReturnToApp).toHaveBeenCalled();
  },
};

export const RequestOverReturnUnnamedApp: Story = {
  args: requestOver('error.auth.flow.parent.expired', { label: 'Return to the service', canReturn: true }),
};

/** No address to return to: the button starts a sign-in without the request. */
export const RequestOverExpired: Story = {
  args: requestOver('error.auth.flow.parent.expired'),
};

export const RequestOverNotFound: Story = {
  args: requestOver('error.auth.flow.parent.not.found'),
};

export const RequestOverCompleted: Story = {
  args: requestOver('error.auth.flow.parent.completed'),
};

/** A sign-up refused because the account exists: the sign-in link of the footer stands beside the message too. */
export const AccountExists: Story = {
  args: story(
    credentials(methods({ emailPassword: true }), {
      credentialPurpose: 'sign-up',
      primaryLabel: 'Sign Up',
      forgotPassword: undefined,
      footer: { prompt: 'Already have an account?', label: 'Sign In', to: '/signin', search: 'invite_token=invitation' },
      error: accountExistsErrorFrom({ id: 'error.api.email.taken' }),
    }),
    { title: 'Create your account' },
  ),
};

const waitingChrome = { title: 'Check your email' };

const waiting = (overrides: Partial<LoginPasswordlessWaitingState> = {}): LoginPasswordlessWaitingState => ({
  kind: 'passwordless-waiting',
  resend: { restartKey: 'challenge-1', onResend: handlers.onResendLink },
  testId: 'passwordless-waiting',
  ...overrides,
});

/** The tab that started a sign-in, waiting while the link is approved on any device. */
export const PasswordlessWaiting: Story = {
  args: story(waiting(), waitingChrome),
};

export const PasswordlessWaitingResendReady: Story = {
  args: story(waiting({ resend: { cooldownSeconds: 0, onResend: handlers.onResendLink } }), waitingChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Resend email' }));
    await expect(handlers.onResendLink).toHaveBeenCalled();
  },
};

export const PasswordlessWaitingResendBusy: Story = {
  args: story(waiting({ resend: { busy: true, onResend: handlers.onResendLink } }), waitingChrome),
};

export const PasswordlessWaitingResendFailed: Story = {
  args: story(
    waiting({
      error: "We couldn't send a new link. Try again.",
      resend: { cooldownSeconds: 0, onResend: handlers.onResendLink },
    }),
    waitingChrome,
  ),
};

const waitOutcome = (message: string) =>
  story(
    {
      kind: 'status',
      tone: 'error',
      message,
      primaryAction: { label: 'Start again', onClick: handlers.onStartAgain },
    },
    { title: 'Sign-in not completed' },
  );

export const PasswordlessWaitDenied: Story = {
  args: waitOutcome(passwordlessWaitDeniedMessage),
};

export const PasswordlessWaitExpired: Story = {
  args: waitOutcome(passwordlessLinkExpiredMessage),
};

export const PasswordlessWaitCompleted: Story = {
  args: waitOutcome(passwordlessWaitCompletedMessage),
};

export const PasswordlessWaitFailed: Story = {
  args: waitOutcome(passwordlessSignInFailedMessage),
};

const approvalChrome = { title: 'Approve sign-in' };

const approval = (overrides: Partial<LoginPasswordlessApprovalFormState> = {}): LoginPasswordlessApprovalFormState => ({
  kind: 'passwordless-approval',
  appName: 'Acme Portal',
  browser: 'Chrome',
  os: 'macOS',
  location: 'Lisbon, Portugal',
  requestedAt: '4 Nov 2026, 16:42',
  testId: 'passwordless-approval',
  onApprove: handlers.onApproveSignIn,
  onDeny: handlers.onDenySignIn,
  ...overrides,
});

/** The device that opened the link. One click answers: Sign in or This wasn't me, equally prominent. */
export const PasswordlessApproval: Story = {
  args: story(approval(), approvalChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Sign in' }));
    await expect(handlers.onApproveSignIn).toHaveBeenCalledWith();
  },
};

export const PasswordlessApprovalLoading: Story = {
  args: story({ kind: 'passwordless-approval', loading: true }, approvalChrome),
};

export const PasswordlessApprovalNoLocation: Story = {
  args: story(approval({ location: null }), approvalChrome),
};

/** The location carries a credit: it shows under the details as a link that opens in a new tab. */
export const PasswordlessApprovalLocationCredit: Story = {
  args: story(
    approval({
      location: 'Australia',
      locationCredit: { text: 'IP Geolocation by DB-IP', url: 'https://db-ip.com' },
    }),
    approvalChrome,
  ),
};

/** The last answer failed for a reason that may pass: the form stays and the reason is announced. */
export const PasswordlessApprovalError: Story = {
  args: story(approval({ error: "We couldn't record your answer. Try again." }), approvalChrome),
};

/** The server did not answer: nothing was decided, so the form stays. */
export const PasswordlessApprovalConnectionError: Story = {
  args: story(approval({ error: approvalConnectionMessage }), approvalChrome),
};

export const PasswordlessApprovalBusy: Story = {
  args: story(approval({ busy: true }), approvalChrome),
};

const approvalFinal = (tone: 'success' | 'error', message: string) =>
  story({ kind: 'status', tone, message }, { title: 'Sign-in request' });

export const PasswordlessApprovalApproved: Story = {
  args: approvalFinal('success', approvalApprovedMessage),
};

export const PasswordlessApprovalDenied: Story = {
  args: approvalFinal('success', approvalDeniedMessage),
};

export const PasswordlessApprovalInvalidLink: Story = {
  args: approvalFinal('error', approvalInvalidMessage),
};

export const PasswordlessApprovalUnavailable: Story = {
  args: approvalFinal('error', approvalUnavailableMessage),
};

export const PasswordlessApprovalExpired: Story = {
  args: approvalFinal('error', approvalExpiredMessage),
};

export const PasswordlessApprovalAlreadyDecided: Story = {
  args: approvalFinal('error', approvalAlreadyDecidedMessage),
};

export const PasswordlessApprovalTooManyCodes: Story = {
  args: approvalFinal('error', approvalAttemptsMessage),
};

/** The request could not be read at all, for a reason that may pass. */
export const PasswordlessApprovalLoadFailed: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'error',
      message: approvalConnectionMessage,
      recoverable: true,
      onRetry: handlers.onRetry,
    },
    { title: 'Sign-in request' },
  ),
};

// Two-factor sign-in: code entry for both factors, enrolment and the recovery codes. These screens use plain chrome,
// with no app settings, logo or custom CSS. The copy here is what the forms pass; the library has none of its own.
// Setup, recovery codes and status stories are built by the runtime's own screen functions.

const backToSignIn = { label: twoFactorBackToSignInLabel, onClick: handlers.onBackToSignIn };

const totpChrome: LoginScreenChrome = {
  title: 'Two-Factor Authentication',
  subtitle: 'Enter the 6-digit code from your authenticator app',
};

const recoveryChrome: LoginScreenChrome = {
  title: 'Use Recovery Code',
  subtitle: twoFactorRecoverySubtitle,
};

const twoFactorCommon = {
  kind: 'two-factor-code',
  trustDevice: { label: 'Trust this device', checked: false, onChange: handlers.onTrustDevice },
  canSubmit: false,
  submitLabel: 'Verify',
  busyLabel: 'Verifying…',
  testId: 'two-factor-code',
  onCodeChange: handlers.onTwoFactorCodeChange,
  onSubmit: handlers.onTwoFactorSubmit,
} as const;

const totpCode = (overrides: Partial<LoginTwoFactorCodeState> = {}): LoginTwoFactorCodeState => ({
  ...twoFactorCommon,
  factor: { type: 'totp', digits: 6 },
  label: 'Verification code',
  code: '',
  alternate: { prompt: 'Lost your device?', label: 'Use recovery code', onClick: handlers.onUseRecoveryCode },
  ...overrides,
});

const recoveryCode = (overrides: Partial<LoginTwoFactorCodeState> = {}): LoginTwoFactorCodeState => ({
  ...twoFactorCommon,
  factor: { type: 'recovery', placeholder: 'XXXX-XXXX-XXXX' },
  label: 'Recovery Code',
  code: '',
  alternate: { prompt: 'Have your device?', label: 'Use authenticator code', onClick: handlers.onUseAuthenticator },
  ...overrides,
});

const sessionOverAlert = { message: twoFactorSignInOverMessage, tone: 'info' } as const;
const rateLimitedAlert = { message: twoFactorRateLimitedMessage, tone: 'error' } as const;

/** The boxes are empty, so Verify waits for the code. */
export const TwoFactorCodeTotp: Story = {
  args: story(totpCode({ autoFocus: true }), totpChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Verification code' })).toHaveFocus();
    await expect(canvas.getByRole('button', { name: 'Verify' })).toBeDisabled();
  },
};

/** The boxes follow the server's `totp_digits`. */
export const TwoFactorCodeTotpEightDigits: Story = {
  args: story(totpCode({ factor: { type: 'totp', digits: 8 } }), {
    ...totpChrome,
    subtitle: 'Enter the 8-digit code from your authenticator app',
  }),
};

/** The server says this sign-in may not ask to trust the device, so the switch is gone. */
export const TwoFactorCodeTotpNoTrustDevice: Story = {
  args: story(totpCode({ trustDevice: undefined }), totpChrome),
};

/** A whole code, with the device trusted. */
export const TwoFactorCodeTotpReady: Story = {
  args: story(
    totpCode({
      code: '123456',
      canSubmit: true,
      trustDevice: { label: 'Trust this device', checked: true, onChange: handlers.onTrustDevice },
    }),
    totpChrome,
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Verify' }));
    await expect(handlers.onTwoFactorSubmit).toHaveBeenCalled();
  },
};

/** The enrolment was saved but the held code went stale: the subtitle says what to do. */
export const TwoFactorCodeTotpSetupSaved: Story = {
  args: story(totpCode(), {
    ...totpChrome,
    subtitle: twoFactorSetupSavedNewCodeMessage,
  }),
};

/** The code is being checked: everything is locked. */
export const TwoFactorCodeTotpBusy: Story = {
  args: story(totpCode({ code: '123456', canSubmit: true, busy: true }), totpChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Verification code' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Verifying…' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Use recovery code' })).toBeDisabled();
  },
};

/** The server rejected the code: stay and try again. */
export const TwoFactorCodeTotpWrongCode: Story = {
  args: story(
    totpCode({
      code: '123456',
      canSubmit: true,
      alert: { message: twoFactorWrongCodeMessage, tone: 'error' },
    }),
    totpChrome,
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Verification code' })).toHaveAttribute('aria-invalid', 'true');
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorWrongCodeMessage);
  },
};

/** No further code can be taken: no Verify, no alternate, only the way out. */
export const TwoFactorCodeTotpLocked: Story = {
  args: story(totpCode({ locked: true, alert: sessionOverAlert, secondaryAction: backToSignIn }), totpChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Verification code' })).toBeDisabled();
    await expect(canvas.queryByRole('button', { name: 'Verify' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Use recovery code' })).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Back to sign in' })).toBeEnabled();
    await expect(canvas.getByRole('status')).toHaveTextContent(twoFactorSignInOverMessage);
  },
};

/** Locked, with no way out passed: nothing but the message. */
export const TwoFactorCodeTotpLockedNoAction: Story = {
  args: story(totpCode({ locked: true, alert: sessionOverAlert }), totpChrome),
};

export const TwoFactorCodeTotpRateLimited: Story = {
  args: story(totpCode({ locked: true, alert: rateLimitedAlert, secondaryAction: backToSignIn }), totpChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorRateLimitedMessage);
    await expect(canvas.queryByRole('button', { name: 'Verify' })).toBeNull();
  },
};

export const TwoFactorCodeTotpDarkTheme: Story = {
  args: story(totpCode(), totpChrome),
  globals: { theme: 'Dark' },
};

/** An app's own logo, and no Passflow mark, on the two-factor code step. */
export const TwoFactorCustomBrand: Story = {
  args: story(totpCode(), { ...totpChrome, customLogo, customLogoAlt: 'ACME logo', removeBranding: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('img', { name: 'ACME logo' })).toBeVisible();
    await expect(canvas.queryByText(/powered by/i)).toBeNull();
  },
};

export const TwoFactorCodeRecovery: Story = {
  args: story(recoveryCode(), recoveryChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Recovery Code' })).toHaveAttribute('placeholder', 'XXXX-XXXX-XXXX');
    await expect(canvas.getByRole('button', { name: 'Verify' })).toBeDisabled();
  },
};

export const TwoFactorCodeRecoveryBusy: Story = {
  args: story(recoveryCode({ code: 'ABCD-EFGH', canSubmit: true, busy: true }), recoveryChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Recovery Code' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Verifying…' })).toBeDisabled();
  },
};

export const TwoFactorCodeRecoveryWrongCode: Story = {
  args: story(
    recoveryCode({ code: 'ABCD-EFGH', canSubmit: true, alert: { message: twoFactorWrongRecoveryCodeMessage, tone: 'error' } }),
    recoveryChrome,
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Recovery Code' })).toHaveAttribute('aria-invalid', 'true');
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorWrongRecoveryCodeMessage);
  },
};

export const TwoFactorCodeRecoveryLocked: Story = {
  args: story(recoveryCode({ locked: true, alert: sessionOverAlert, secondaryAction: backToSignIn }), recoveryChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Recovery Code' })).toBeDisabled();
    await expect(canvas.queryByRole('button', { name: 'Verify' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Use authenticator code' })).toBeNull();
  },
};

export const TwoFactorCodeRecoveryRateLimited: Story = {
  args: story(recoveryCode({ locked: true, alert: rateLimitedAlert, secondaryAction: backToSignIn }), recoveryChrome),
};

export const TwoFactorCodeRecoveryDarkTheme: Story = {
  args: story(recoveryCode(), recoveryChrome),
  globals: { theme: 'Dark' },
};

const TwoFactorCodePlayground: FC = () => {
  const [code, setCode] = useState('');
  const [trusted, setTrusted] = useState(false);

  return (
    <LoginScreen
      chrome={totpChrome}
      state={totpCode({
        code,
        canSubmit: code.length === 6,
        trustDevice: { label: 'Trust this device', checked: trusted, onChange: setTrusted },
        onCodeChange: setCode,
      })}
    />
  );
};

export const TwoFactorCodeInteractive: Story = {
  args: story(totpCode(), totpChrome),
  render: () => <TwoFactorCodePlayground />,
};

const setupStart = (overrides: Partial<Parameters<typeof getTwoFactorSetupStartScreen>[0]> = {}): LoginScreenProps =>
  getTwoFactorSetupStartScreen({ busy: false, secondaryAction: backToSignIn, onStart: handlers.onSetupStart, ...overrides });

/** A QR-shaped sample PNG that encodes nothing, so the image state needs no network. */
const sampleQrCode =
  'iVBORw0KGgoAAAANSUhEUgAAABkAAAAZAQAAAADskrjOAAAAfUlEQVR42mNgZDnAwFArFM/A4PruIgODSyeIqAMSNQZAMYaPQNkFd2QbGCrTzBkY5h1Sa2B4aO7fwFD1nbmBIddIo4FhR8+TBoYrJ7gYGCS9dzAwuDNeAOqQn9bAwPhHHmiymA3Q5EVngMQLpgYGl4OeDQy1KaYMDIwMTxgASlUlaQXOc6AAAAAASUVORK5CYII=';

const sampleSecret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

type SetupCodeProps = Parameters<typeof getTwoFactorSetupCodeScreen>[0];

const setupCode = ({
  data,
  ...overrides
}: Partial<Omit<SetupCodeProps, 'data'>> & { data?: Partial<SetupCodeProps['data']> } = {}): LoginScreenProps =>
  getTwoFactorSetupCodeScreen({
    data: { secret: sampleSecret, qr_code: sampleQrCode, totp_digits: 6, ...data } as SetupCodeProps['data'],
    busy: false,
    secondaryAction: backToSignIn,
    onSubmit: handlers.onSetupCode,
    ...overrides,
  });

/** Nothing has been asked of the server yet: the tap on Get Started is what spends a request. */
export const TwoFactorSetupStart: Story = {
  args: setupStart(),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Get Started' }));
    await expect(handlers.onSetupStart).toHaveBeenCalled();
  },
};

export const TwoFactorSetupStartBusy: Story = {
  args: setupStart({ busy: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Loading…' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: twoFactorBackToSignInLabel })).toBeDisabled();
  },
};

/** A user who signs in with an emailed or texted code: an authenticator app, or recovery codes for the code. */
export const TwoFactorSetupStartWithRecoveryCodes: Story = {
  args: setupStart({
    secondaryAction: undefined,
    otherAction: { label: 'Get recovery codes', onClick: handlers.onSetupOther },
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Get Started',
      'Get recovery codes',
    ]);
    await userEvent.click(canvas.getByRole('button', { name: 'Get recovery codes' }));
    await expect(handlers.onSetupOther).toHaveBeenCalled();
  },
};

export const TwoFactorSetupStartError: Story = {
  args: setupStart({ error: twoFactorTryAgainMessage }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(twoFactorTryAgainMessage);
  },
};

/** `TwoFactorSetupForm` given `onCancel`: Cancel, not a way back to sign in. */
export const TwoFactorSetupStartCancel: Story = {
  args: setupStart({ secondaryAction: { label: 'Cancel', onClick: handlers.onBackToSignIn } }),
};

/** A link that replaces the authenticator the user already has: the same step, with copy that says why. */
export const TwoFactorSetupStartReplace: Story = {
  args: getTwoFactorSetupReplaceStartScreen({ busy: false, secondaryAction: backToSignIn, onStart: handlers.onSetupStart }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Set Up a New Authenticator')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Get Started' })).toBeEnabled();
  },
};

/** `TwoFactorSetupForm` for a signed-in user who already has two-factor authentication on: no Get Started. */
export const TwoFactorSetupEnrolled: Story = {
  args: getTwoFactorSetupEnrolledScreen(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Two-factor authentication is on for your account.')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Get Started' })).toBeNull();
  },
};

/** QR, the secret behind a toggle, and a code to confirm. A whole code does not submit by itself. */
export const TwoFactorSetupCode: Story = {
  args: setupCode(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('img', { name: '2FA QR Code' })).toBeVisible();
    await expect(canvas.queryByText(sampleSecret)).toBeNull();
    await userEvent.type(canvas.getByRole('textbox'), '123456');
    await expect(handlers.onSetupCode).not.toHaveBeenCalled();
    await expect(canvas.getByRole('button', { name: 'Confirm & Enable' })).toBeEnabled();
  },
};

export const TwoFactorSetupCodeSecretShown: Story = {
  args: setupCode(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: "Can't scan? Enter code manually" }));
    await expect(canvas.getByText(sampleSecret)).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Hide manual code' })).toBeVisible();
  },
};

/** The server sent no image: no broken `<img>` and no toggle, the secret is simply there. */
export const TwoFactorSetupCodeEmptyQr: Story = {
  args: setupCode({ data: { qr_code: '' } }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('img', { name: '2FA QR Code' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: "Can't scan? Enter code manually" })).toBeNull();
    await expect(canvas.getByText(sampleSecret)).toBeVisible();
  },
};

export const TwoFactorSetupCodeEightDigits: Story = {
  args: setupCode({ data: { totp_digits: 8 } }),
};

export const TwoFactorSetupCodeBusy: Story = {
  args: setupCode({ busy: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox')).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Confirming…' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: twoFactorBackToSignInLabel })).toBeDisabled();
  },
};

export const TwoFactorSetupCodeError: Story = {
  args: setupCode({ error: twoFactorWrongCodeMessage }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorWrongCodeMessage);
  },
};

/** A notice, not a failure: nothing typed is wrong, so the empty field stays valid and there is no red alert. */
export const TwoFactorSetupCodeChanged: Story = {
  args: setupCode({ notice: twoFactorSetupCodeChangedMessage }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(twoFactorSetupCodeChangedMessage);
    await expect(canvas.queryByRole('alert')).toBeNull();
    await expect(canvas.getByRole('textbox')).not.toHaveAttribute('aria-invalid', 'true');
  },
};

export const TwoFactorSetupCodeDarkTheme: Story = {
  args: setupCode(),
  globals: { theme: 'Dark' },
};

const TwoFactorSetupPlayground: FC = () => {
  const [replaced, setReplaced] = useState(false);

  return (
    <LoginScreen
      {...setupCode({
        data: { secret: replaced ? 'NEWSECRETNEWSECRET' : sampleSecret },
        notice: replaced ? twoFactorSetupCodeChangedMessage : undefined,
        onSubmit: () => setReplaced(true),
      })}
    />
  );
};

/** The server asked for a new setup: a new secret, a notice, and the typed code clears. */
export const TwoFactorSetupCodeReplaced: Story = {
  args: setupCode(),
  render: () => <TwoFactorSetupPlayground />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('textbox'), '123456');
    await userEvent.click(canvas.getByRole('button', { name: 'Confirm & Enable' }));
    await expect(canvas.getByRole('status')).toHaveTextContent(twoFactorSetupCodeChangedMessage);
    await expect(canvas.getByRole('textbox')).toHaveValue('');
  },
};

const recoveryCodes = (overrides: Partial<Parameters<typeof getTwoFactorRecoveryCodesScreen>[0]> = {}): LoginScreenProps => {
  const screen = getTwoFactorRecoveryCodesScreen({
    codes: ['A1B2-C3D4', 'E5F6-G7H8', 'I9J0-K1L2', 'M3N4-O5P6', 'Q7R8-S9T0', 'U1V2-W3X4', 'Y5Z6-A7B8', 'C9D0-E1F2'],
    busy: false,
    onContinue: handlers.onSavedRecoveryCodes,
    ...overrides,
  });
  // The runtime's copy writes to the clipboard, which a story must not do. Download keeps the runtime's: it only saves a file.
  return { ...screen, state: { ...screen.state, onCopy: handlers.onCopyRecoveryCodes } as LoginScreenProps['state'] };
};

export const TwoFactorRecoveryCodes: Story = {
  args: recoveryCodes(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('listitem')).toHaveLength(8);
    await expect(canvas.getByRole('note')).toHaveTextContent(
      "Save these codes. Each works once, and you won't see them again.",
    );
    await expect(canvas.getByRole('button', { name: 'Download' })).toBeEnabled();
    await userEvent.click(canvas.getByRole('button', { name: 'Copy' }));
    await expect(handlers.onCopyRecoveryCodes).toHaveBeenCalled();
  },
};

/** The longest codes a server issues. On a narrow screen they stand under each other. */
export const TwoFactorLongRecoveryCodes: Story = {
  args: recoveryCodes({
    codes: ['ABCDEFGHJKMNPQRS', 'TUVWXYZ23456789A', 'BCDEFGHJKMNPQRST', 'UVWXYZ23456789AB'],
  }),
};

/** The sign-in is finishing: Continue is locked, and the codes can still be copied or downloaded. */
export const TwoFactorRecoveryCodesBusy: Story = {
  args: recoveryCodes({ busy: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Finishing sign-in…' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Copy' })).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Download' })).toBeEnabled();
  },
};

/** Finishing failed: the codes stay, so they are not lost, and Continue can be tried again. */
export const TwoFactorRecoveryCodesError: Story = {
  args: recoveryCodes({ error: twoFactorTryAgainMessage }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorTryAgainMessage);
    await expect(canvas.getAllByRole('listitem')).toHaveLength(8);
    await expect(canvas.getByRole('button', { name: 'Continue' })).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Download' })).toBeEnabled();
  },
};

/** A state built without `downloadLabel` and `onDownload`: Copy stands alone. */
export const TwoFactorRecoveryCodesWithoutDownload: Story = {
  args: (() => {
    const screen = recoveryCodes();
    const { downloadLabel: _label, onDownload: _download, ...state } = screen.state as LoginTwoFactorRecoveryCodesState;
    return { ...screen, state };
  })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Copy' })).toBeEnabled();
    await expect(canvas.queryByRole('button', { name: 'Download' })).toBeNull();
  },
};

export const TwoFactorRecoveryCodesDarkTheme: Story = {
  args: recoveryCodes(),
  globals: { theme: 'Dark' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Copy' })).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Download' })).toBeEnabled();
  },
};

/** What the flow draws for an enrolment state. Only `verify` has no screen, and no story asks for it. */
const enrollmentScreen = (screen: TwoFactorEnrollmentScreen) =>
  getTwoFactorEnrollmentScreenProps(
    {
      screen,
      read: handlers.onRetry,
      sendLink: handlers.onSendSetupLink,
      begin: handlers.onSetupStart,
      confirm: handlers.onSetupCode,
      finish: handlers.onSavedRecoveryCodes,
      end: fn(),
      complete: fn(),
    },
    handlers.onBackToSignIn,
  ) as LoginScreenProps;

/** The screen waits on a request: only a progress message. */
export const StatusWorking: Story = {
  args: enrollmentScreen({ kind: 'loading' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Checking your sign-in…');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** A way back beside the primary action. This is the email link screen before anything is sent. */
export const StatusWithSecondaryAction: Story = {
  args: enrollmentScreen({ kind: 'email_link', sent: false, sends: 0, busy: false }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: twoFactorBackToSignInLabel }));
    await expect(handlers.onBackToSignIn).toHaveBeenCalled();
  },
};

/** The primary action's request is in flight: both actions are locked. */
export const StatusBusyPrimary: Story = {
  args: enrollmentScreen({ kind: 'email_link', sent: false, sends: 1, busy: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: twoFactorBackToSignInLabel })).toBeDisabled();
  },
};

/** The notice stays and the failure shows beside it, with the primary action still there. */
export const StatusWithError: Story = {
  args: enrollmentScreen({ kind: 'email_link', sent: true, sends: 2, busy: false, error: twoFactorSendFailedMessage }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Check your email');
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorSendFailedMessage);
    await expect(canvas.getByRole('button', { name: 'Send again' })).toBeEnabled();
  },
};

/** The taps are used up: only the way back is left. */
export const StatusSecondaryActionOnly: Story = {
  args: enrollmentScreen({ kind: 'email_link', sent: true, sends: 3, busy: false }),
};

/** A failed read: the retry, and the way back beside it. */
export const StatusRetryWithSecondaryAction: Story = {
  args: enrollmentScreen({ kind: 'read_failed' }),
};

/** The server refused the invitation in the second factor: only a new sign-in, without it, goes on. */
export const StatusInvitationRefused: Story = {
  args: enrollmentScreen({ kind: 'ended', message: invitationLinkErrorMessage, invitationRefused: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(invitationLinkErrorMessage);
    await userEvent.click(canvas.getByRole('button', { name: twoFactorSignInLabel }));
    await expect(handlers.onBackToSignIn).toHaveBeenCalled();
  },
};

/** The second factor is accepted, and the page works out where the user goes. */
export const StatusSignedIn: Story = {
  args: enrollmentScreen({ kind: 'finished' }),
};

/** The page waits for the first read of its session. */
export const SessionLoading: Story = {
  args: story(
    { kind: 'status', tone: 'working', message: 'One moment.', testId: 'session-loading' },
    { title: 'Checking your session' },
  ),
};

const sessionError = (message: string, overrides: Partial<LoginStatusState> = {}) =>
  story(
    {
      kind: 'status',
      tone: 'error',
      message,
      recoverable: true,
      onRetry: handlers.onRetry,
      testId: 'session-error',
      ...overrides,
    },
    { title: 'We could not check your session' },
  );

/** The session could not be read: the server's message, and another try. */
export const SessionError: Story = {
  args: sessionError('Something went wrong. Try again later.'),
};

/** The server refused the session itself, so signing in again is offered beside the retry. */
export const SessionErrorSignInAgain: Story = {
  args: sessionError('This account cannot be used here.', {
    secondaryAction: { label: 'Sign in again', onClick: handlers.onBackToSignIn },
  }),
};

/** A sign-in that came back to the page could not be completed. */
export const LandingFailed: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'error',
      message: passwordlessSignInFailedMessage,
      primaryAction: { label: 'Sign in again', onClick: handlers.onBackToSignIn },
      testId: 'landing-failed',
    },
    { title: 'We could not sign you in' },
  ),
};

/** The page is leaving for the hosted sign-in. */
export const HostedSignInStarting: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'working',
      message: 'One moment.',
      primaryAction: { label: 'Sign in', busy: true, onClick: handlers.onBackToSignIn },
    },
    { title: 'Taking you to sign-in' },
  ),
};

/** The session ended in the open page, or the user came back from the hosted page without signing in. */
export const HostedSignInSignedOut: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'info',
      infoIcon: 'info',
      message: 'Sign in to continue.',
      primaryAction: { label: 'Sign in', onClick: handlers.onBackToSignIn },
    },
    { title: 'You are signed out' },
  ),
};

/** The invitation was accepted, and accepting it ended the session. */
export const JoinedSignedOut: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'success',
      message: 'Sign in again to continue.',
      detail: 'If your password no longer works, choose Forgot Password.',
      primaryAction: { ...backToSignIn, label: 'Sign in again' },
      testId: 'joined-signed-out',
    },
    { title: "You've joined the workspace" },
  ),
};

/** The invitation was accepted, and the server refuses its address. Nothing to press: only an administrator can help. */
export const JoinedAddressRefused: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'info',
      infoIcon: 'info',
      message: 'This service does not allow the address it was asked to return to. Contact your administrator.',
      testId: 'joined-refused',
    },
    { title: "You've joined the workspace" },
  ),
};

/** The app is not set up for this page. Nothing to press: only its administrator can help. */
export const SignInSetupError: Story = {
  args: story(
    { kind: 'status', tone: 'error', message: setupErrorMessage, testId: 'sign-in-setup' },
    { title: 'We could not finish your sign-in' },
  ),
};

/** The page was opened with an address it cannot return to. Nothing to press: the app starts the sign-in. */
export const StartFromApp: Story = {
  args: story(
    {
      kind: 'status',
      tone: 'info',
      infoIcon: 'info',
      message: 'Open the service you want to use and sign in from there.',
      testId: 'start-from-app',
    },
    { title: 'Start the sign-in from the service' },
  ),
};

// SSO: the connections beside the other methods of the sign-in form, then SSO as the only way in.

const connection = { id: 'conn-acme', name: 'Acme' };
const connections = [
  connection,
  { id: 'conn-globex', name: 'Globex' },
  { id: 'conn-long', name: 'Acme Corporation International Holdings Contractors and Partners Directory' },
];

const withConnections = (methodsConfig: LoginMethodConfig, overrides: Partial<LoginCredentialsState> = {}) =>
  story(credentials(methodsConfig, { connections: [connection], onConnection: handlers.onConnection, ...overrides }));

/** No social provider: the connection is the only button under the divider, which says "Or continue with". */
export const SsoEntry: Story = {
  args: withConnections(methods({ emailPassword: true })),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Acme' }));
    await expect(handlers.onConnection).toHaveBeenCalledWith('conn-acme');
  },
};

/** Nothing to type and no passkey: with no divider above it, the button says "Continue with". */
export const SsoEntryNoDivider: Story = {
  args: withConnections(methods({ providers: [Providers.google] })),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button', { name: 'Continue with Acme' })).toBeEnabled();
  },
};

/** One provider: its full-width button, then the connection. */
export const SsoEntryWithProvider: Story = {
  args: withConnections(methods({ emailPassword: true, providers: [Providers.google] })),
};

// The providers box draws icons only from three providers on. Core's enum names two, so the rest are named by icon id.
const providerGrid = [Providers.google, Providers.facebook, 'github', 'microsoft'] as Providers[];

/** Several connections under an icon grid; a name too long for its button ends in an ellipsis. */
export const SsoEntryWithProviderGrid: Story = {
  args: withConnections(methods({ emailPassword: true, providers: providerGrid }), { connections }),
};

/** A passkey and nothing to type: the connection follows the passkey button under the divider. */
export const SsoEntryPasskeyOnly: Story = {
  args: withConnections(methods({ passkey: true })),
};

/** The form is busy: the connection is locked with the providers. */
export const SsoEntryBusy: Story = {
  args: withConnections(methods({ emailPassword: true, providers: [Providers.google] }), { busy: true }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button', { name: 'Acme' })).toBeDisabled();
  },
};

/** The connection is starting: its button shows the spinner, and every other control is locked. */
export const SsoEntryStarting: Story = {
  args: withConnections(methods({ emailPassword: true, providers: [Providers.google] }), {
    connections,
    pendingConnectionId: connections[0]?.id,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: connections[0]?.name })).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: connections[1]?.name })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Sign In' })).toBeDisabled();
  },
};

export const SsoEntryDarkTheme: Story = {
  args: withConnections(methods({ emailPassword: true, providers: [Providers.google] })),
  globals: { theme: 'Dark' },
};

// The login through the person's company, offered for the typed email address.

const companyLogin = { connectionId: connection.id, onStart: handlers.onConnection };
const companyOffer = { ...companyLogin, note: 'You can log in through your company.' };
const companyRefusal: LoginCredentialsState['error'] = {
  message: 'To use this email address, log in through your company.',
  scope: 'form',
};

const companyRefusedSignUp = (overrides: Partial<LoginCredentialsState> = {}) =>
  story(
    credentials(methods({ emailPassword: true, passkey: true }), {
      credentialPurpose: 'sign-up',
      primaryLabel: 'Sign Up',
      passkeyLabel: 'Sign Up with a Passkey',
      forgotPassword: undefined,
      footer: { prompt: 'Already have an account?', label: 'Sign In', to: '/signin' },
      error: companyRefusal,
      ...overrides,
    }),
    { title: 'Create your account', subtitle: 'For Passflow by Madappgang', variant: 'sign-in' },
  );

const offeredBeforeCode = story(
  credentials(methods({ emailPassword: true, emailOtp: true }), {
    companyLogin: {
      ...companyLogin,
      note: 'You can log in through your company. To get a code or a link instead, press that button again.',
    },
  }),
);

/** Asked before a code is sent: the same button again sends the code. */
export const CompanyLoginOffered: Story = {
  args: offeredBeforeCode,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Log in through your company' }));
    await expect(handlers.onConnection).toHaveBeenCalledWith('conn-acme');
  },
};

/** Asked after a refused password: the button stands under the error, without the note. */
export const CompanyLoginAfterError: Story = {
  args: story(
    credentials(methods({ emailPassword: true }), {
      error: { message: deviceErrorOfType('bad_credentials').message, scope: 'credentials' },
      companyLogin: companyOffer,
    }),
  ),
};

/** The server refused a sign-up with an address of a company. */
export const CompanyLoginRefused: Story = {
  args: companyRefusedSignUp({ companyLogin }),
};

/** The refusal did not name the company's connection. */
export const CompanyLoginRefusedNoButton: Story = {
  args: companyRefusedSignUp(),
};

/** The company's login is opening: its button shows the spinner, and every other control is locked. */
export const CompanyLoginStarting: Story = {
  args: story(
    credentials(methods({ emailPassword: true, emailOtp: true, providers: [Providers.google] }), {
      companyLogin: companyOffer,
      pendingConnectionId: companyLogin.connectionId,
    }),
  ),
};

export const CompanyLoginPasskeyOnly: Story = {
  args: story(credentials(methods({ passkey: true }), { companyLogin: companyOffer })),
};

/** The passkey view with its Email field: an edit of the address takes the offer away. */
export const CompanyLoginPasskeyEmail: Story = {
  args: passkeySignUp('required', { error: companyRefusal, companyLogin }),
  play: async ({ canvasElement }) => {
    await userEvent.type(within(canvasElement).getByLabelText('Email'), 'a');
    await expect(handlers.onReset).toHaveBeenCalled();
  },
};

export const CompanyLoginProvidersOnly: Story = {
  args: story(credentials(methods({ providers: [Providers.google] }), { companyLogin: companyOffer })),
};

export const CompanyLoginDarkTheme: Story = {
  args: offeredBeforeCode,
  globals: { theme: 'Dark' },
};

/** "Sign In" with an email address and no password asks whether the address has a company login. */
const EmailWithoutPasswordPlayground: FC = () => {
  const [asked, setAsked] = useState(false);
  const [pending, setPending] = useState<string>();

  return (
    <LoginScreen
      chrome={chrome}
      state={credentials(methods({ emailPassword: true }), {
        companyLogin: asked ? { ...companyOffer, onStart: setPending } : undefined,
        pendingConnectionId: pending,
        onEmail: () => setAsked(true),
        onReset: () => setAsked(false),
      })}
    />
  );
};

export const EmailWithoutPassword: Story = {
  args: story(credentials(methods({ emailPassword: true }))),
  render: () => <EmailWithoutPasswordPlayground />,
};

const companyChrome: LoginScreenChrome = { title: 'Acme', subtitle: 'Sign in to Documents' };

const sso = (overrides: Partial<LoginSsoState> = {}): LoginSsoState => ({
  kind: 'sso',
  connections: [connection],
  onStart: handlers.onConnection,
  ...overrides,
});

/** A company's sign-in page: its name, the app, and one button with the look of "Sign In". */
export const Sso: Story = {
  args: story(sso(), companyChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('button')).toHaveLength(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Continue with Acme' }));
    await expect(handlers.onConnection).toHaveBeenCalledWith('conn-acme');
  },
};

/** The sign-in is starting: the button shows the spinner and ignores presses. */
export const SsoStarting: Story = {
  args: story(sso({ pendingId: 'conn-acme' }), companyChrome),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Continue with Acme' });
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).toHaveAttribute('aria-disabled', 'true');
  },
};

/** The start failed: the message shows, and the button can be pressed again. */
export const SsoFailed: Story = {
  args: story(sso({ error: "We couldn't start the sign-in. Try again." }), companyChrome),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent("We couldn't start the sign-in. Try again.");
    await expect(canvas.getByRole('button', { name: 'Continue with Acme' })).toBeEnabled();
  },
};

/** A message of several lines is as wide as the button. */
export const SsoFailedLongMessage: Story = {
  args: story(sso({ error: authRedirectErrorFrom('error.sso.email.taken') }), companyChrome),
};

/** A name too long for the one button ends in an ellipsis. */
export const SsoLongName: Story = {
  args: story(sso({ connections: connections.slice(2) })),
};

/** The sign-in form of an app that takes SSO only, with several connections: none stands out. */
export const SsoSeveral: Story = {
  args: story(sso({ connections })),
};

/** One of several is starting: the others are locked. */
export const SsoSeveralStarting: Story = {
  args: story(sso({ connections, pendingId: 'conn-long' })),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Continue with Acme' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Continue with Globex' })).toBeDisabled();
  },
};

export const SsoDarkTheme: Story = {
  args: story(sso(), companyChrome),
  globals: { theme: 'Dark' },
};

export const SsoStartingDarkTheme: Story = {
  args: story(sso({ pendingId: 'conn-acme' }), companyChrome),
  globals: { theme: 'Dark' },
};

// The other states of a company's sign-in page use `status`. While it loads it looks like SessionLoading.

/** The address names no company. Nothing to press. */
export const SsoNotFound: Story = {
  args: story({ kind: 'status', tone: 'error', message: ssoLoginPageNotFoundMessage }, { title: 'Sign-in page not found' }),
};

/** The sign-in ended on the company's page, with no app to go to. */
export const SsoSignedIn: Story = {
  args: story({ kind: 'status', tone: 'success', message: "You're signed in" }, companyChrome),
};
