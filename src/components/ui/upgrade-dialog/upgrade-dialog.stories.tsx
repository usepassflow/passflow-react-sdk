import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import {
  DEFAULT_FACTOR_LABELS,
  loginNotEnoughMessage,
  UPGRADE_FACTOR_CODE_CONTRACTS,
  UPGRADE_FACTORS_UNAVAILABLE_DETAIL,
  UPGRADE_NO_FACTOR_MESSAGE,
  UPGRADE_REDIRECT_FAILED_DETAIL,
  UPGRADE_UNAVAILABLE_DETAIL,
  UPGRADE_UNSATISFIABLE_DETAIL,
  upgradeRateLimitedMessage,
} from './state-mapping';
import type { UpgradeDialogFactor, UpgradeDialogProps, UpgradeDialogState, UpgradeFactorCodeContract } from './types';
import { UpgradeDialog } from './upgrade-dialog';

const handlers = {
  onSelectFactor: fn(),
  onToggleAlternatives: fn(),
  onSubmit: fn(),
  onCancel: fn(),
  onDismiss: fn(),
  onRetry: fn(),
  onSignIn: fn(),
  onResend: fn(),
  onContinue: fn(),
};

/** A code whose length the server gave: one box per digit. */
const digitBoxes = (digits: number): UpgradeFactorCodeContract => ({
  entry: 'boxes',
  maxLength: digits,
  inputMode: 'numeric',
  autoComplete: 'one-time-code',
  autoCapitalize: 'off',
});

const totp: UpgradeDialogFactor = {
  type: 'totp',
  label: 'Authenticator app',
  hint: 'Enter the code from your authenticator app',
  input: 'code',
  code: digitBoxes(6),
};

const eightDigitTotp: UpgradeDialogFactor = { ...totp, code: digitBoxes(8) };

/** The hosted step-up, where the server has not given the code's length. */
const totpLengthUnknown: UpgradeDialogFactor = { ...totp, code: UPGRADE_FACTOR_CODE_CONTRACTS.totp };

const passkey: UpgradeDialogFactor = {
  type: 'passkey',
  label: 'Passkey',
  hint: 'Confirm with your device',
  input: 'none',
};

const recovery: UpgradeDialogFactor = {
  type: 'recovery_codes',
  label: 'Recovery code',
  hint: 'Enter one of your single-use recovery codes',
  input: 'code',
  code: UPGRADE_FACTOR_CODE_CONTRACTS.recovery_codes,
};

const emailCode: UpgradeDialogFactor = {
  type: 'email_otp',
  ...DEFAULT_FACTOR_LABELS.email_otp,
  input: 'code',
  code: UPGRADE_FACTOR_CODE_CONTRACTS.email_otp,
};

const smsCode: UpgradeDialogFactor = {
  type: 'sms_otp',
  ...DEFAULT_FACTOR_LABELS.sms_otp,
  input: 'code',
  code: UPGRADE_FACTOR_CODE_CONTRACTS.sms_otp,
};

const maskedEmail = 'j***@e***.com';

const challenge = (overrides: Partial<Extract<UpgradeDialogState, { kind: 'challenge' }>> = {}) =>
  ({
    kind: 'challenge',
    factors: [totp, passkey, recovery],
    selected: 'totp',
    reason: 'This action needs extra verification',
    busy: false,
    error: null,
    showAlternatives: false,
    testId: 'upgrade-dialog-challenge',
    onSelectFactor: handlers.onSelectFactor,
    onToggleAlternatives: handlers.onToggleAlternatives,
    onSubmit: handlers.onSubmit,
    onCancel: handlers.onCancel,
    ...overrides,
  }) satisfies UpgradeDialogState;

type ChallengeOverrides = Parameters<typeof challenge>[0];

const emailCodeChallenge = (overrides: ChallengeOverrides = {}) =>
  challenge({ factors: [emailCode, totp], selected: 'email_otp', onResend: handlers.onResend, ...overrides });

const smsCodeChallenge = (overrides: ChallengeOverrides = {}) =>
  challenge({ factors: [smsCode, totp], selected: 'sms_otp', onResend: handlers.onResend, ...overrides });

const story = (state: UpgradeDialogState, title?: string): UpgradeDialogProps => ({
  open: true,
  title,
  state,
});

const meta = {
  title: 'Components/UpgradeDialog',
  component: UpgradeDialog,
  tags: ['autodocs'],
  parameters: {
    controls: { disable: true },
  },
} satisfies Meta<typeof UpgradeDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The suggested factor first, with the alternatives behind "use another way". The authenticator code is typed into one
 * box per digit, as on the sign-in screen.
 */
export const Challenge: Story = {
  args: story(challenge()),
};

/** An authenticator app the server says gives eight-digit codes: eight boxes. */
export const ChallengeEightDigitAuthenticator: Story = {
  args: story(challenge({ factors: [eightDigitTotp, passkey, recovery] })),
};

/**
 * An authenticator code whose length is not known, as on the hosted step-up: a text field that takes up to eight
 * digits, so neither a six- nor an eight-digit code is cut short.
 */
export const ChallengeAuthenticatorLengthUnknown: Story = {
  args: story(challenge({ factors: [totpLengthUnknown, passkey, recovery] })),
};

/** The factor list: "use another way" expanded, the current choice pressed. */
export const ChallengeAlternatives: Story = {
  args: story(challenge({ showAlternatives: true })),
};

/** A selected factor awaiting a code — the user picked recovery codes from the list. */
export const ChallengeAwaitingCode: Story = {
  args: story(challenge({ selected: 'recovery_codes', showAlternatives: true })),
};

/**
 * The recovery-code field, which is a different input contract from the OTP one
 * and not merely a different label: the server issues 12-character alphanumeric
 * codes and accepts a configured length up to 16, so the field caps at 16, uses
 * the text keyboard, upper-cases what is typed and claims no OTP autofill.
 * Compare with `Challenge`, whose authenticator code goes into six boxes on a numeric keypad. The
 * contract travels with the factor — see `UPGRADE_FACTOR_CODE_CONTRACTS`.
 */
export const ChallengeRecoveryCodeContract: Story = {
  args: story(challenge({ factors: [recovery, totp], selected: 'recovery_codes' })),
};

/** A rejected code: the dialog stays open, the field is invalid, and the attempt is retryable. */
export const ChallengeWrongCode: Story = {
  args: story(challenge({ error: 'Wrong code. Try again.' })),
};

/**
 * The factor the server says is not enrolled. `not_registered` is retryable, so
 * the dialog stays on the challenge with the alternatives open rather than
 * showing a terminal panel (§3.3).
 */
export const ChallengeFactorNotRegistered: Story = {
  args: story(
    challenge({
      error: 'This verification method is not set up for this account.',
      showAlternatives: true,
      factors: [passkey, recovery],
      selected: 'passkey',
    }),
  ),
};

/** An emailed code: where it went, under the field, and the way to ask for a new one under Verify. */
export const ChallengeCodeSent: Story = {
  args: story(emailCodeChallenge({ codeNotice: { kind: 'sent', sentTo: maskedEmail } })),
};

/** An app that sends eight-digit codes: one box per digit. */
export const ChallengeCodeSentEightDigits: Story = {
  args: story(
    emailCodeChallenge({
      factors: [{ ...emailCode, code: digitBoxes(8) }, totp],
      codeNotice: { kind: 'sent', sentTo: maskedEmail },
    }),
  ),
};

/** An app that sends four-digit codes. */
export const ChallengeCodeSentFourDigits: Story = {
  args: story(smsCodeChallenge({ factors: [{ ...smsCode, code: digitBoxes(4) }, totp], codeNotice: { kind: 'sent' } })),
};

/** A texted code the server gave no address for: the line says only that it was sent. */
export const ChallengeCodeSentNoAddress: Story = {
  args: story(smsCodeChallenge({ codeNotice: { kind: 'sent' } })),
};

/**
 * A new code is being asked for: the control reads as busy and keeps focus, the line still names the code already
 * sent, and Verify waits for the answer.
 */
export const ChallengeCodeSending: Story = {
  args: story(emailCodeChallenge({ codeNotice: { kind: 'sending', sentTo: maskedEmail } })),
};

/** A code is being asked for and none is known yet: the same busy control and waiting Verify, with no line. */
export const ChallengeCodeRequesting: Story = {
  args: story(emailCodeChallenge({ codeNotice: { kind: 'requesting' } })),
};

/** The server sent a new code. */
export const ChallengeNewCodeSent: Story = {
  args: story(emailCodeChallenge({ codeNotice: { kind: 'resent', sentTo: maskedEmail } })),
};

/** A new texted code, with no address to name. */
export const ChallengeNewCodeSentNoAddress: Story = {
  args: story(smsCodeChallenge({ codeNotice: { kind: 'resent' } })),
};

/** The server kept the code it had already sent, so that one is still the code to type. */
export const ChallengeCodeStillOnItsWay: Story = {
  args: story(emailCodeChallenge({ codeNotice: { kind: 'unchanged' } })),
};

/** A refused request for a new code: the error line says how long to wait, and the code sent before still works. */
export const ChallengeResendRefused: Story = {
  args: story(
    emailCodeChallenge({
      codeNotice: { kind: 'sent', sentTo: maskedEmail },
      error: upgradeRateLimitedMessage(300, undefined),
      errorAbout: 'resend',
    }),
  ),
};

/** A factor that sends a code, before any answer about it: no line yet, and a new code can still be asked for. */
export const ChallengeCodeNoNote: Story = {
  args: story(emailCodeChallenge()),
};

/** The emailed and texted codes in the factor list, named as the sign-in screens name them. */
export const ChallengeCodeFactors: Story = {
  args: story(
    emailCodeChallenge({
      factors: [emailCode, smsCode, totp, recovery],
      showAlternatives: true,
      codeNotice: { kind: 'sent', sentTo: maskedEmail },
    }),
  ),
};

/** Submit is disabled while the answer is in flight. */
export const ChallengeSubmitting: Story = {
  args: story(challenge({ busy: true })),
};

/** A single factor: no "use another way" control at all. */
export const ChallengeSingleFactor: Story = {
  args: story(challenge({ factors: [totp] })),
};

/** Passkey suggested: `input: 'none'`, so there is no code field to fill. */
export const PasskeySuggested: Story = {
  args: story(challenge({ factors: [passkey, totp, recovery], selected: 'passkey' })),
};

/**
 * The passkey ceremony is running; cancelling still reaches the controller.
 * The activity ring is `Spinner size='small'` — see `Components/Spinner` for
 * the primitive that owns its geometry.
 */
export const Working: Story = {
  args: story({
    kind: 'working',
    message: 'Waiting for your passkey…',
    detail: 'Follow the prompt from your device to confirm it is you.',
    testId: 'upgrade-dialog-working',
    onCancel: handlers.onCancel,
  }),
};

/**
 * Every waiter replayed cleanly and no stated bar went unmet. The state carries
 * its own way out — a Done control, Escape, an overlay click, and an auto-close
 * timer — so a successful elevation can never leave a modal over the app.
 */
export const Success: Story = {
  args: story({
    kind: 'success',
    message: 'Verification complete',
    detail: 'Your request is continuing.',
    testId: 'upgrade-dialog-success',
    onDismiss: handlers.onDismiss,
  }),
};

/** The same success with the timer disabled: the explicit Done control is the only exit. */
export const SuccessManualClose: Story = {
  args: story({
    kind: 'success',
    message: 'Verification complete',
    detail: 'Your request is continuing.',
    autoCloseMs: 0,
    dismissLabel: 'Done',
    testId: 'upgrade-dialog-success-manual',
    onDismiss: handlers.onDismiss,
  }),
};

/**
 * Elevated and still not enough — the replay was re-challenged. This must never
 * read as success (architecture §13.4).
 */
export const Insufficient: Story = {
  args: story({
    kind: 'insufficient',
    message: 'Verified to AAL2; this action requires AAL3',
    detail: 'The elevation succeeded but the action was challenged again. Nothing was completed.',
    obtained: { acrValues: '2', level: 2 },
    required: { acrValues: '3', level: 3 },
    testId: 'upgrade-dialog-insufficient',
    onDismiss: handlers.onDismiss,
  }),
};

/** Insufficient, with the one way left: a fresh sign-in. The in-app dialog offers it. */
export const InsufficientSignInAgain: Story = {
  args: story({
    kind: 'insufficient',
    message: 'Verified to AAL2; this action requires AAL3',
    detail: 'The elevation succeeded but the action was challenged again. Nothing was completed.',
    obtained: { acrValues: '2', level: 2 },
    required: { acrValues: '3', level: 3 },
    testId: 'upgrade-dialog-insufficient-sign-in',
    onSignIn: handlers.onSignIn,
    onDismiss: handlers.onDismiss,
  }),
};

/** A freshness re-challenge: `max_age` demanded, no level. */
export const InsufficientFreshness: Story = {
  args: story({
    kind: 'insufficient',
    message: 'Verified, but this action needs a more recent check',
    obtained: { level: 2 },
    required: { maxAge: 300 },
    testId: 'upgrade-dialog-insufficient-freshness',
    onDismiss: handlers.onDismiss,
  }),
};

/** The person has just logged in, and the action needs more. The server named no level, so none is shown. */
export const LoginNotEnough: Story = {
  args: story({
    kind: 'insufficient',
    message: loginNotEnoughMessage(['passkey', 'totp']),
    obtained: {},
    required: {},
    testId: 'upgrade-dialog-login-not-enough',
    onSignIn: handlers.onSignIn,
    onDismiss: handlers.onDismiss,
  }),
};

/** The user dismissed the dialog, or the passkey ceremony was cancelled. */
export const Cancelled: Story = {
  args: story({
    kind: 'cancelled',
    message: 'Verification cancelled',
    detail: 'The action that needed extra verification was not completed.',
    testId: 'upgrade-dialog-cancelled',
    onDismiss: handlers.onDismiss,
  }),
};

/** A transport failure that the user may retry. */
export const TransportFailureRetryable: Story = {
  args: story({
    kind: 'transport',
    message: 'Verification could not be completed',
    detail: 'The verification request failed before it reached the server.',
    retryable: true,
    testId: 'upgrade-dialog-transport',
    onRetry: handlers.onRetry,
    onDismiss: handlers.onDismiss,
  }),
};

/** FR1's non-retryable 400: the factor is unsupported, or there is no session to elevate. */
export const TransportFailureFinal: Story = {
  args: story({
    kind: 'transport',
    message: 'Verification could not be completed',
    detail: 'The server refused this verification method for your account.',
    retryable: false,
    testId: 'upgrade-dialog-transport-final',
    onDismiss: handlers.onDismiss,
  }),
};

/**
 * No factor of this account reaches the level, and the server says a fresh sign-in would not either, so the dialog
 * offers none: it says why and closes.
 */
export const NoUsableFactor: Story = {
  args: story({
    kind: 'unsatisfiable',
    message: "Extra security isn't set up",
    detail: UPGRADE_UNSATISFIABLE_DETAIL,
    required: { acrValues: '3', level: 3 },
    testId: 'upgrade-dialog-unsatisfiable',
    onDismiss: handlers.onDismiss,
  }),
};

/** The user holds no verification method that reaches the level: nothing to choose, only Close. */
export const NoFactor: Story = {
  args: story({
    kind: 'no-factor',
    message: UPGRADE_NO_FACTOR_MESSAGE,
    testId: 'upgrade-dialog-no-factor',
    onDismiss: handlers.onCancel,
  }),
};

/** The user's verification methods could not be read: the step-up ends with a message to try again later. */
export const FactorsUnavailable: Story = {
  args: story({
    kind: 'transport',
    message: 'Verification could not be completed',
    detail: UPGRADE_FACTORS_UNAVAILABLE_DETAIL,
    retryable: false,
    testId: 'upgrade-dialog-factors-unavailable',
    onDismiss: handlers.onDismiss,
  }),
};

const redirect = (busy: boolean): UpgradeDialogState => ({
  kind: 'redirect',
  message: "Confirm it's you on the sign-in page",
  detail: "You'll come back here afterwards. Then try the action again.",
  busy,
  testId: 'upgrade-dialog-redirect',
  onContinue: handlers.onContinue,
  onCancel: handlers.onCancel,
});

/** Token-exchange (BFF) mode: the step-up runs on the hosted sign-in page, and Continue goes there. */
export const StepUpRedirect: Story = {
  args: story(redirect(false)),
};

/** Continue was pressed and the browser is on its way to the hosted sign-in page. */
export const StepUpRedirecting: Story = {
  args: story(redirect(true)),
};

/** Token-exchange (BFF) mode, and the hosted sign-in could not be opened for a step-up. */
export const StepUpRedirectUnavailable: Story = {
  args: story({
    kind: 'unavailable',
    message: 'Verification is unavailable',
    detail: UPGRADE_REDIRECT_FAILED_DETAIL,
    testId: 'upgrade-dialog-redirect-unavailable',
    onDismiss: handlers.onDismiss,
  }),
};

/** 501 / BFF — the deployment cannot elevate at all. */
export const Unavailable: Story = {
  args: story({
    kind: 'unavailable',
    message: 'Verification is unavailable',
    detail: UPGRADE_UNAVAILABLE_DETAIL,
    testId: 'upgrade-dialog-unavailable',
    onDismiss: handlers.onDismiss,
  }),
};

/** The server's own attempt budget ran out — `challenge_too_many_attempts`. */
export const Exhausted: Story = {
  args: story({
    kind: 'exhausted',
    message: 'Too many attempts',
    detail: 'No attempts are left for this verification. Start the action again to retry.',
    testId: 'upgrade-dialog-exhausted',
    onDismiss: handlers.onDismiss,
  }),
};

/** The server's rate limit answered: the wait it named, and no new prompt. */
export const RateLimited: Story = {
  args: story({
    kind: 'exhausted',
    message: upgradeRateLimitedMessage(30, undefined),
    testId: 'upgrade-dialog-rate-limited',
    onDismiss: handlers.onDismiss,
  }),
};

/**
 * The CONTROLLER's local budget ran out — core's terminal `attempts_exhausted`
 * kind. It is the same panel as `Exhausted` (one row of §13.3's settlement
 * table) and it is terminal on purpose: the last failure in the loop is usually
 * a retryable `wrong_code`, and routing it by that made the dialog re-prompt
 * forever for a challenge the server will never accept again.
 */
export const AttemptsExhausted: Story = {
  args: story({
    kind: 'exhausted',
    message: 'Too many attempts',
    detail: 'Too many incorrect attempts. Verification was not completed.',
    testId: 'upgrade-dialog-attempts-exhausted',
    onDismiss: handlers.onDismiss,
  }),
};

/** A custom title, which is the only chrome the dialog takes. */
export const CustomTitle: Story = {
  args: story(challenge(), 'Confirm it is you to transfer funds'),
};

/**
 * The cancel-ACTION state: the prompt is still open and the user can back out.
 * `onCancel` resolves the caller cleanly — which is why this is not the terminal
 * `Cancelled` panel (that one carries `onDismiss` and reports an outcome). §10.2
 * requires both to be catalogued separately.
 */
export const ChallengeCancel: Story = {
  args: story(challenge({ cancelLabel: 'Not now' })),
};
