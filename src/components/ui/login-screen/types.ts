import type { PassflowPasswordPolicySettings, Providers } from '@passflow/core';
import type { AuthUiError, DefaultMethod } from '@/types';
import type { AntiBotCheckProps } from '../anti-bot';

export type LoginScreenChrome = {
  title: string;
  /** Put on the heading as its `data-testid`. */
  titleTestId?: string;
  subtitle?: string;
  /**
   * `sign-in` and `reset-password` keep the wrapper class (`passflow-signin-wrapper`,
   * `passflow-reset-password-wrapper`) that an app's custom CSS may target.
   */
  variant?: 'sign-in' | 'reset-password';
  customCss?: string;
  customLogo?: string;
  customLogoAlt?: string;
  removeBranding?: boolean;
  /**
   * The account the screen is for, as the server sent it: a line of the heading, under the subtitle. A two-factor
   * state's own `account` wins over it.
   */
  account?: LoginTwoFactorCodeAccount;
};

export type LoginCredentialsValues = {
  method: DefaultMethod | null;
  emailOrUsername: string;
  phone: string;
  password: string;
};

export type LoginScreenLink = {
  prompt: string;
  label: string;
  to: string;
  search?: string;
};

/** A scope with its label, as read from the server's metadata. The device screens add a switch to it (`LoginConsentScope`). */
export type LoginAccessScope = {
  scope: string;
  label: string;
  description?: string;
};

/** A notice either names the app with a sentence about it, or shows only the code and the access it asks for. */
export type LoginScreenNotice = {
  code?: string;
  codeTestId?: string;
  /** What approving gives the app access to. */
  resources?: LoginConsentResource[];
  /** Switchable scopes with their claims. */
  choices?: LoginScopeChoicesProps;
} & (
  | { appName: string; message: string; appNameTestId?: string }
  | { appName?: never; message?: never; appNameTestId?: never }
);

export type LoginIdentityMethod = {
  id: DefaultMethod;
  label: string;
  selectLabel: string;
  requiredMessage: string;
  format?: 'email';
  password: boolean;
  passwordlessLabel?: string;
};

export type LoginMethodConfig = {
  identities: LoginIdentityMethod[];
  passkey: boolean;
  providers: Providers[];
};

export type LoginCredentialsState = {
  kind: 'credentials';
  methods: LoginMethodConfig;
  passwordPolicy: PassflowPasswordPolicySettings | null;
  credentialPurpose?: 'sign-in' | 'sign-up';
  initialMethod?: DefaultMethod | null;
  forcePasskey?: boolean;
  allowPasskeyToggle?: boolean;
  disabled?: boolean;
  busy?: boolean;
  /** What screen readers hear while busy. Default `Signing in…`. */
  busyLabel?: string;
  /** While a passkey sign-in is busy, a Cancel link under its button abandons the wait. */
  onCancel?: () => void;
  error?: AuthUiError | null;
  primaryLabel?: string;
  passwordlessLabelPrefix?: string;
  passkeyLabel?: string;
  testId?: string;
  primaryTestId?: string;
  notice?: LoginScreenNotice;
  /** `card` makes the actions as wide as the card above them, for a screen whose notice is that wide. Default `button`. */
  actionWidth?: 'button' | 'card';
  forgotPassword?: {
    to: string;
    getSearch?: (method: DefaultMethod | null) => string;
  };
  footer?: LoginScreenLink;
  /** Present: the link "I have trouble signing in" shows under `footer`. */
  recovery?: { to: string; search?: string };
  onPassword?: (values: LoginCredentialsValues) => void;
  onPasswordless?: (values: LoginCredentialsValues) => void;
  /**
   * The passkey view has an Email field. `optional` lets it stay empty. A passkey press on a form for a username or a
   * phone number opens this view, unless an email address is typed there.
   */
  passkeyEmail?: 'required' | 'optional';
  /**
   * Gets the typed values. On sign-up a typed email address is checked first; an empty field is allowed, unless
   * `passkeyEmail` is `required`.
   */
  onPasskey?: (values: LoginCredentialsValues) => void;
  /**
   * Present: a security-key button shows under the passkey button while an identifier field is shown. It checks the
   * identifier field first, then calls back with the typed values.
   */
  onSecurityKey?: (values: LoginCredentialsValues) => void;
  /** Default `Sign In with a Security Key`. */
  securityKeyLabel?: string;
  onProvider?: (provider: Providers) => void;
  /** A provider sign-in is in flight: that provider's button shows the spinner and every other control is disabled. */
  pendingProvider?: Providers;
  /** The app's SSO connections: a button for each shows under the social buttons, when `onConnection` is present. */
  connections?: LoginSsoConnection[];
  /** A connection is being started: its button shows the spinner and every other control is disabled. */
  pendingConnectionId?: string;
  onConnection?: (id: string) => void;
  /** A login through the person's company: its button shows under the form's message. */
  companyLogin?: {
    connectionId: string;
    /** The text above the button when the form has no error. */
    note?: string;
    onStart: (connectionId: string) => void;
  };
  /** Present: "Sign In" can be pressed with an email address and no password. */
  onEmail?: (values: LoginCredentialsValues) => void;
  onReset?: () => void;
  /** Shown beside the alert when `error.startAgain` is set: the request behind this form is gone. */
  onStartAgain?: () => void;
};

export type LoginCodeEntryState = {
  kind: 'code-entry';
  label?: string;
  initialCode?: string;
  error?: string | null;
  busy?: boolean;
  submitLabel?: string;
  testId?: string;
  onSubmit: (code: string) => void;
};

/** The resend control of the emailed-code step. Omitted when the code cannot be sent again. */
export type LoginEmailCodeResend = {
  /** Seconds the control waits before it can be pressed. Default 30; restarts on every press and on `restartKey` change. */
  cooldownSeconds?: number;
  /** Changes when a new code was sent (pass the challenge id): restarts the cooldown and clears the typed code. */
  restartKey?: string;
  /** A resend is in flight. */
  busy?: boolean;
  /** Nothing else on the step can start during a resend. Default: the person can still go back or send the code they have. */
  locksStep?: boolean;
  /** Default `Resend code`. */
  label?: string;
  onResend: () => void;
};

/** The way back out of the step, such as `Use a different email` or `Back to sign in`. */
export type LoginScreenAction = {
  label: string;
  onClick: () => void;
};

/**
 * The emailed verification code step: the server's prompt, a row of code boxes,
 * Verify, Resend and a way back.
 */
export type LoginEmailCodeState = {
  kind: 'email-code';
  /** The server's prompt, such as "We sent a code to a***@example.com."; it also names the code field. */
  message: string;
  /** Digits in the code. Default 6. */
  length?: number;
  /** The server's answer to a failed verify or resend; clears the typed code. */
  error?: string | null;
  /** A verify is in flight: the code, Resend and the way back are locked. */
  busy?: boolean;
  /** Default `Verify`. */
  submitLabel?: string;
  resend?: LoginEmailCodeResend;
  secondaryAction?: LoginScreenAction;
  testId?: string;
  onSubmit: (code: string) => void;
};

/** One SSO connection. Its button reads "Continue with <name>", or the name alone under "Or continue with". */
export type LoginSsoConnection = {
  id: string;
  name: string;
};

/** SSO is the only way to sign in: one button for each connection, in the order given. A single one is a primary button. */
export type LoginSsoState = {
  kind: 'sso';
  connections: LoginSsoConnection[];
  /** The connection being started: its button shows the spinner, and all of them are locked. */
  pendingId?: string;
  error?: string | null;
  testId?: string;
  onStart: (id: string) => void;
};

/** Choosing a new password: for a reset, or to finish an account started by email. */
export type LoginNewPasswordState = {
  kind: 'new-password';
  passwordPolicy: PassflowPasswordPolicySettings | null;
  /** Default `New password`. */
  label?: string;
  /** Default `Enter your new password below.` */
  hint?: string;
  error?: string | null;
  /** The password is being saved: the field and the button are locked. */
  busy?: boolean;
  /** Default `Save new password`. */
  submitLabel?: string;
  /** The way back. */
  secondaryAction?: LoginScreenAction;
  testId?: string;
  onSubmit: (password: string) => void;
};

export type LoginPasskeyProgressState = {
  kind: 'passkey-progress';
  working: boolean;
  message: string;
  actionLabel?: string;
  error?: string | null;
  recoverable?: boolean;
  retryLabel?: string;
  testId?: string;
  onAction?: () => void;
  onRetry?: () => void;
};

export type LoginDeviceApprovalState = {
  kind: 'device-approval';
  code?: string;
  resources?: LoginConsentResource[];
  /** Switchable scopes with their claims. */
  choices?: LoginScopeChoicesProps;
  /** A one-tap approval stopped here for a review: a line above the access says so, and takes the initial focus. */
  stopped?: boolean;
  identity?: string | null;
  busy?: boolean;
  error?: string | null;
  actionLabel?: string;
  busyLabel?: string;
  testId?: string;
  actionTestId?: string;
  codeTestId?: string;
  onApprove: () => void;
};

/** A second factor the screen can take, named as the server names it. */
export type LoginSecondFactorMethod = 'totp' | 'recovery_codes';

export type LoginSecondFactorState = {
  kind: 'second-factor';
  /** The factors on offer; the first is shown first. */
  methods: LoginSecondFactorMethod[];
  /**
   * How many digits the authenticator code has, as the server said. With it the code is typed into boxes and submits
   * on its last digit. Absent: the length is unknown, and the code goes in a text field that takes up to 8 digits.
   */
  totpDigits?: 6 | 8;
  /** The account that signed in: a line of the heading, under the subtitle. */
  identity?: string | null;
  busy?: boolean;
  error?: string | null;
  submitLabel?: string;
  testId?: string;
  onSubmit: (method: LoginSecondFactorMethod, code: string) => void;
  /** Called when the user switches factor, so a stale error can be cleared. */
  onMethodChange?: () => void;
};

/**
 * Which factor `two-factor-code` asks for: authenticator boxes, boxes for a code the server sent, or a recovery code
 * field. `totp-any-length` is an authenticator code whose length the caller does not know: a numeric text field that
 * takes up to 8 digits, so a guessed length locks nobody out.
 */
export type LoginTwoFactorCodeFactor =
  | { type: 'totp'; digits: number }
  | { type: 'totp-any-length' }
  | { type: 'sent'; digits: number }
  | { type: 'recovery'; placeholder?: string };

/** The message of a second-factor step. `error` marks the code invalid; `info` does not. */
export type LoginTwoFactorCodeAlert = {
  message: string;
  tone: 'error' | 'info';
};

/** The "trust this device" option. */
export type LoginTwoFactorTrustDevice = {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

/** The other factor: `prompt` is a sentence, `label` the link that follows it. */
export type LoginTwoFactorCodeAlternate = {
  prompt: string;
  label: string;
  onClick: () => void;
};

/** Who is signing in: `prompt` is the words before `hint`, the account as the server sent it. */
export type LoginTwoFactorCodeAccount = {
  prompt: string;
  hint: string;
};

/** Code entry at sign-in, for the verify and recovery forms. The code is controlled and all copy comes through props. */
export type LoginTwoFactorCodeState = {
  kind: 'two-factor-code';
  factor: LoginTwoFactorCodeFactor;
  /** Names the code field. */
  label: string;
  code: string;
  /** The account this sign-in belongs to, masked by the server: a line of the heading, under the subtitle. */
  account?: LoginTwoFactorCodeAccount;
  /** Absent when this sign-in may not ask to trust the device: the switch is gone. */
  trustDevice?: LoginTwoFactorTrustDevice;
  /** A line under the trust switch, above the card, that also describes the code field. */
  note?: string;
  /** A check is in flight: the code, the switch and every action are locked, and Verify shows `busyLabel`. */
  busy?: boolean;
  canSubmit: boolean;
  /** No further code can be taken: the code and the switch are disabled, and Verify and `alternate` are gone. */
  locked?: boolean;
  alert?: LoginTwoFactorCodeAlert;
  submitLabel: string;
  busyLabel: string;
  alternate?: LoginTwoFactorCodeAlternate;
  /** Sends the code again, with its countdown. For a `sent` factor only; gone when `locked`. */
  resend?: LoginEmailCodeResend;
  /** The way out. It stays when `locked`. */
  secondaryAction?: LoginScreenAction;
  autoFocus?: boolean;
  testId?: string;
  onCodeChange: (code: string) => void;
  onSubmit: () => void;
};

/** `prompting`: the browser is asking for the passkey. `verifying`: the server is checking the answer. */
export type LoginTwoFactorPasskeyPhase = 'idle' | 'prompting' | 'verifying';

/** Asking for a passkey as the second factor. All copy comes through props. */
export type LoginTwoFactorPasskeyState = {
  kind: 'two-factor-passkey';
  /** The account this sign-in belongs to, masked by the server: a line of the heading, under the subtitle. */
  account?: LoginTwoFactorCodeAccount;
  /** Absent when this sign-in may not ask to trust the device: the switch is gone. */
  trustDevice?: LoginTwoFactorTrustDevice;
  /** Focuses the passkey button when the screen opens. */
  autoFocus?: boolean;
  /** Any phase but `idle` locks the switch and every action, and the passkey button shows `busyLabel`. */
  phase: LoginTwoFactorPasskeyPhase;
  /** The passkey cannot be used any more: the switch is disabled, and the passkey button and `alternate` are gone. */
  locked?: boolean;
  alert?: LoginTwoFactorCodeAlert;
  actionLabel: string;
  busyLabel: string;
  alternate?: LoginTwoFactorCodeAlternate;
  /** The way out. It stays when `locked`. */
  secondaryAction?: LoginScreenAction;
  testId?: string;
  onAction: () => void;
};

/** A second factor the method list can offer, named as the server names it. */
export type LoginTwoFactorMethodId = 'totp' | 'email_otp' | 'sms_otp' | 'passkey' | 'push_webpush' | 'recovery_codes';

export type LoginTwoFactorMethodOption = {
  id: LoginTwoFactorMethodId;
  label: string;
};

/** The other second factors to choose from. All copy comes through props. */
export type LoginTwoFactorMethodsState = {
  kind: 'two-factor-methods';
  /** Names the list for assistive technology. */
  label: string;
  options: readonly LoginTwoFactorMethodOption[];
  /** Focuses the first option when the list opens. */
  autoFocus?: boolean;
  /** The method being switched to: its button shows a spinner, and every button and `secondaryAction` are locked. */
  busyId?: LoginTwoFactorMethodId;
  error?: string | null;
  /** A line under the list, such as why a factor is not in it. */
  note?: string;
  /** The way back. */
  secondaryAction?: LoginScreenAction;
  testId?: string;
  onSelect: (id: LoginTwoFactorMethodId) => void;
};

/** Enrolment before anything was requested from the server. */
export type LoginTwoFactorSetupStartState = {
  kind: 'two-factor-setup';
  step: 'start';
  startLabel: string;
  busyLabel: string;
  busy?: boolean;
  error?: string | null;
  secondaryAction?: LoginScreenAction;
  /** Another thing the user can do here instead of starting, such as getting recovery codes. Shown under the start. */
  otherAction?: LoginScreenAction;
  testId?: string;
  onStart: () => void;
};

/** Enrolment with a secret: scan it or type it, then confirm a code. A new `secret` clears the typed code. */
export type LoginTwoFactorSetupCodeState = {
  kind: 'two-factor-setup';
  step: 'code';
  /** Bare base64 PNG. When empty, no image shows and the secret is always visible. */
  qrCode: string;
  qrAlt: string;
  secret: string;
  /** Introduces the secret wherever it is visible. */
  secretLabel: string;
  showSecretLabel: string;
  hideSecretLabel: string;
  /** Digits in the code, from the server's `totp_digits`. */
  digits: number;
  /** Names the code field. */
  codeLabel: string;
  submitLabel: string;
  busyLabel: string;
  busy?: boolean;
  alert?: LoginTwoFactorCodeAlert;
  secondaryAction?: LoginScreenAction;
  testId?: string;
  onSubmit: (code: string) => void;
};

export type LoginTwoFactorSetupState = LoginTwoFactorSetupStartState | LoginTwoFactorSetupCodeState;

/** The recovery codes, shown once after enrolment. */
export type LoginTwoFactorRecoveryCodesState = {
  kind: 'two-factor-recovery-codes';
  /** A neutral note that the codes will not be shown again. */
  warning: string;
  codes: string[];
  copyLabel: string;
  /** With `onDownload`, shows a Download button beside Copy. */
  downloadLabel?: string;
  continueLabel: string;
  busyLabel: string;
  /** `onContinue` is in flight: Continue is locked, the codes can still be copied. */
  busy?: boolean;
  error?: string | null;
  testId?: string;
  onCopy: () => void;
  /** Saves the codes as a text file. Without it and `downloadLabel`, Copy stands alone. */
  onDownload?: () => void;
  onContinue: () => void;
};

export type LoginInvitationState = {
  kind: 'invitation';
  identity?: string | null;
  /** Leaves out the line about who is signed in, for a session that does not name its person. */
  withoutIdentity?: boolean;
  /** The session is no longer the shown person's, or could not be checked: leaves out who is signed in and the question. */
  personChanged?: boolean;
  inviterName?: string | null;
  busy?: boolean;
  error?: string | null;
  acceptLabel?: string;
  busyLabel?: string;
  switchAccountLabel?: string;
  createAccountLabel?: string;
  testId?: string;
  acceptTestId?: string;
  onAccept: () => void;
  onSwitchAccount: () => void;
  /** Without it there is no such button. */
  onCreateAccount?: () => void;
};

/** Confirming a sign-out: Sign out and Cancel. Who is signed in is the chrome's `subtitle`. */
export type LoginSignOutState = {
  kind: 'sign-out';
  /** The sign-out is in flight: Sign out shows `busyLabel` with a spinner, Cancel is locked. */
  busy?: boolean;
  error?: string | null;
  /** Default `Sign out`. */
  confirmLabel?: string;
  /** Default `Signing out…`. */
  busyLabel?: string;
  /** Default `Cancel`. */
  cancelLabel?: string;
  testId?: string;
  confirmTestId?: string;
  cancelTestId?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export type LoginGeneralErrorState = {
  kind: 'general-error';
  message?: string;
  detail?: string;
  actionLabel?: string;
  testId?: string;
  /** The way on. Without it the screen has no button, for an error the user cannot leave. */
  onAction?: () => void;
};

export type LoginConsentScope = {
  scope: string;
  label: string;
  description?: string;
  /** Always granted: drawn as a plain line, with no switch. */
  required?: boolean;
  granted: boolean;
  /** Claims this scope releases: listed under the row while it is on. */
  claims?: LoginClaim[];
};

/** One claim as the screen lists it. `entry` keys it; `label` is what a person reads. */
export type LoginClaim = { entry: string; label: string };

/** Switchable scopes with their claims, for the device screens. */
export type LoginScopeChoicesProps = {
  scopes: LoginConsentScope[];
  /** Claims released whatever the switches say: drawn under "This service will receive". */
  receives?: LoginClaim[];
  /** No scope is on: the approving buttons are disabled and LoginNoScopeHint shows. */
  noScopeOn?: boolean;
  /**
   * Id for LoginNoScopeHint. Set by the screen component that owns the approving buttons (LoginDeviceApproval,
   * LoginCredentials) from its own useId; flow mappers leave it unset.
   */
  noScopeHintId?: string;
  disabled?: boolean;
  onToggleScope: (scope: string) => void;
};

export type LoginConsentResource = {
  uri: string;
  name?: string;
  /** What the application may do with this resource, drawn inside its card. */
  scopes?: LoginConsentScope[];
};

export type LoginConsentWarning = {
  code: string;
  /** `critical` and `high` are announced as alerts. */
  severity: 'critical' | 'high' | 'notice' | 'info';
  message: string;
};

export type LoginConsentState = {
  kind: 'consent';
  appName: string;
  clientHost?: string;
  /** Where the decision sends the user. */
  redirectHost?: string;
  /** The host drawn like the title, when it says more about the application than its name does. */
  prominentHost?: 'client' | 'redirect';
  verified?: boolean;
  /** The product that the redirect address belongs to. It says nothing about the application's own name: a grey line, no badge. */
  knownAs?: string;
  /** The redirect goes to an app on the user's own computer. */
  redirectLoopback?: boolean;
  resources?: LoginConsentResource[];
  /** Shown in the given order. They never lock Allow. */
  warnings?: LoginConsentWarning[];
  scopes: LoginConsentScope[];
  /** Claims released whatever the switches say: drawn under "This service will receive". */
  receives?: LoginClaim[];
  /** No scope is on: Allow is disabled and LoginNoScopeHint shows. */
  noScopeOn?: boolean;
  prompt?: string;
  busy?: boolean;
  error?: string | null;
  allowLabel?: string;
  denyLabel?: string;
  busyLabel?: string;
  testId?: string;
  allowTestId?: string;
  denyTestId?: string;
  appNameTestId?: string;
  onToggleScope: (scope: string) => void;
  onAllow: () => void;
  onDeny: () => void;
};

export type LoginStatusState = {
  kind: 'status';
  /**
   * `info` is a neutral notice, such as "check your email"; it keeps the normal logo. `working` is a progress message,
   * for a request the screen waits on.
   */
  tone: 'success' | 'error' | 'disabled' | 'info' | 'working';
  /** The icon above an `info` message: `mail` (default) for "check your email", `info` for a plain notice. */
  infoIcon?: 'mail' | 'info';
  message: string;
  detail?: string;
  /** A failure beside the message, under any tone, such as a send that failed on an `info` notice. */
  error?: string | null;
  recoverable?: boolean;
  retryLabel?: string;
  testId?: string;
  onRetry?: () => void;
  primaryAction?: LoginScreenAction & {
    /** Its request is in flight: the action and `secondaryAction` are locked. Pass the in-flight wording as `label`. */
    busy?: boolean;
  };
  /** The way back out, such as `Back to sign in`. It shows beside `primaryAction`, the retry, or alone. */
  secondaryAction?: LoginScreenAction;
  /** A link row under the message, such as `Already have an account? Sign In`. */
  link?: LoginScreenLink;
};

/**
 * The tab that started a cross-device sign-in, waiting while the link is approved. The outcome messages use `status`,
 * with a primary action labelled `Start again`.
 */
export type LoginPasswordlessWaitingState = {
  kind: 'passwordless-waiting';
  /** The answer to a failed resend. */
  error?: string | null;
  /** The label defaults to `Resend email`. */
  resend?: LoginEmailCodeResend;
  testId?: string;
};

/** Who the location came from, shown as a link. */
export type LoginLocationCredit = {
  text: string;
  url: string;
};

/**
 * The device that opened the link, approving or denying the sign-in. It shows no identity, and the final messages use
 * `status`.
 */
export type LoginPasswordlessApprovalFormState = {
  kind: 'passwordless-approval';
  loading?: false;
  appName: string;
  browser: string;
  os: string;
  /** Omitted from the screen when null. */
  location: string | null;
  /** Shown under the location as a link; ignored when `location` is null. */
  locationCredit?: LoginLocationCredit | null;
  /** Ready to display. */
  requestedAt: string;
  /** Why the last answer failed. */
  error?: string | null;
  /** An answer is in flight: both actions are locked. */
  busy?: boolean;
  testId?: string;
  onApprove: () => void;
  onDeny: () => void;
};

/** The sign-in request is still being read: only a progress message shows. */
export type LoginPasswordlessApprovalLoadingState = {
  kind: 'passwordless-approval';
  loading: true;
};

export type LoginPasswordlessApprovalState = LoginPasswordlessApprovalFormState | LoginPasswordlessApprovalLoadingState;

/** `waiting`: the other browser has not answered yet. `verifying`: it approved and the sign-in is being finished. */
export type LoginTwoFactorPushPhase = 'waiting' | 'verifying';

/** Waiting for a push approval on the user's other browser. Outcomes use `status`. */
export type LoginTwoFactorPushState = {
  kind: 'two-factor-push';
  /** The 6 digits to enter on the other browser. */
  number: string;
  /** Seconds until the request expires; the component formats m:ss. */
  secondsLeft: number;
  /** `waiting` polls; `verifying` finishes the sign-in after the approval. */
  phase: LoginTwoFactorPushPhase;
  /** The account this sign-in belongs to, masked by the server: a line of the heading, under the subtitle. */
  account?: LoginTwoFactorCodeAccount;
  alternate?: LoginTwoFactorCodeAlternate;
  /** The way out. */
  secondaryAction?: LoginScreenAction;
  testId?: string;
};

/**
 * The browser that received a push sign-in request, approving it with the number from the sign-in screen or refusing
 * it. It shows no identity, and the final messages use `status`.
 */
export type LoginPushApprovalFormState = {
  kind: 'push-approval';
  loading?: false;
  appName: string;
  browser: string;
  os: string;
  /** Omitted from the screen when null. */
  location: string | null;
  ip: string;
  /** Ready to display. */
  requestedAt: string;
  /** The digits typed so far; the field is controlled. */
  number: string;
  /** Why the last answer failed, such as a wrong number with the tries left. */
  error?: string | null;
  /** An answer is in flight: the field and both actions are locked. */
  busy?: boolean;
  testId?: string;
  onNumberChange: (number: string) => void;
  onApprove: () => void;
  onDeny: () => void;
};

/** The push sign-in request is still being read: only a progress message shows. */
export type LoginPushApprovalLoadingState = {
  kind: 'push-approval';
  loading: true;
};

export type LoginPushApprovalState = LoginPushApprovalFormState | LoginPushApprovalLoadingState;

/** What a person can try before a recovery. Each is shown only when it fits the app. */
export type LoginAccountRecoveryAdvice = { passkey: boolean; password: boolean; provider: boolean };

export type LoginAccountRecoveryField = 'email' | 'phone' | 'username' | 'email_or_username';

/** A first proof. `admin_request` asks an administrator, `admin_token` takes the token one gave. */
export type LoginAccountRecoveryOption = 'email_code' | 'recovery_code' | 'admin_request' | 'admin_token';

export type LoginAccountRecoveryMethod = 'passkey' | 'password';

/** A removed login of the app itself. */
export type LoginAccountRecoveryOwnLogin = 'passkey' | 'security_key' | 'password';

/** A removed provider login. Without a name the line says "A provider login". */
export type LoginAccountRecoveryProvider = { name?: string };

/** One step of an account recovery. The component owns the fixed words. */
export type LoginAccountRecoveryView =
  | {
      step: 'who';
      advice: LoginAccountRecoveryAdvice;
      field: LoginAccountRecoveryField;
      /** Links such as "Use a phone number", for an app that names no login of its own. */
      otherFields?: readonly LoginAccountRecoveryField[];
      onField?: (field: LoginAccountRecoveryField) => void;
      onSubmit: (value: string) => void;
      onBackToLogin: () => void;
    }
  | {
      step: 'how';
      options: readonly LoginAccountRecoveryOption[];
      /** The option being started: its button shows a spinner, and every button is locked. */
      busyOption?: LoginAccountRecoveryOption;
      onSelect: (option: LoginAccountRecoveryOption) => void;
      onBack: () => void;
    }
  | {
      step: 'set-up';
      methods: readonly LoginAccountRecoveryMethod[];
      /** `this-page`: says that another login page of the app may not accept the passkey. */
      passkeyWorks?: 'this-page';
      /** The lines under the words that "What to do instead" opens. */
      advice: LoginAccountRecoveryAdvice;
      minutes: number;
      onPasskey: () => void;
      onPassword: () => void;
      onCancel: () => void;
    }
  | {
      step: 'done';
      setUp: LoginAccountRecoveryMethod;
      /** Each kind once. With no provider either, no old login is named. */
      removedLogins: readonly LoginAccountRecoveryOwnLogin[];
      /** Each once, named after the others, with a line of its own. Empty: no provider login was removed. */
      removedProviders: readonly LoginAccountRecoveryProvider[];
      /** Recovery codes left. Absent: no line about them. */
      codesLeft?: number;
      /** No recovery code is left, and the next login asks for the authenticator app. */
      needsAuthenticator: boolean;
      onLogIn: () => void;
    };

/** The own steps of an account recovery. Its code, second-factor, password and notice steps use the other states. */
export type LoginAccountRecoveryState = {
  kind: 'account-recovery';
  view: LoginAccountRecoveryView;
  /** A request is in flight: every field and action is locked, but not Cancel of the set-up step. */
  busy?: boolean;
  error?: string | null;
  testId?: string;
};

export type LoginScreenState =
  | LoginAccountRecoveryState
  | LoginCredentialsState
  | LoginCodeEntryState
  | LoginEmailCodeState
  | LoginSsoState
  | LoginPasswordlessWaitingState
  | LoginPasswordlessApprovalState
  | LoginPushApprovalState
  | LoginNewPasswordState
  | LoginPasskeyProgressState
  | LoginDeviceApprovalState
  | LoginSecondFactorState
  | LoginTwoFactorCodeState
  | LoginTwoFactorMethodsState
  | LoginTwoFactorPasskeyState
  | LoginTwoFactorPushState
  | LoginTwoFactorSetupState
  | LoginTwoFactorRecoveryCodesState
  | LoginInvitationState
  | LoginGeneralErrorState
  | LoginConsentState
  | LoginSignOutState
  | LoginStatusState;

export type LoginScreenProps = {
  chrome: LoginScreenChrome;
  state: LoginScreenState;
  /**
   * The human check of a `human_only` app, drawn after the state's content. It stays the same element while the
   * state changes (credentials to email code), so a vendor widget keeps working for a resend. Absent: no check.
   */
  antiBot?: AntiBotCheckProps;
};
