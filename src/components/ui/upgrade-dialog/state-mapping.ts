/**
 * Pure mapping from the controller's prompt request plus local UI state to the
 * dialog's rendering union. No React, no DOM, no styling — architecture §10.2
 * classifies this as non-visual state mapping, which is why it is the one file
 * in this folder a Vitest spec may cover.
 *
 * The inputs are declared structurally — `UpgradePromptSnapshot` is the shape of
 * `UpgradePromptRequest` that the dialog actually reads — but the one judgement
 * that is NOT structural is which kind of failure an error is: that belongs to
 * `@passflow/core`, which raises the errors, and is imported from it.
 */

import { classifyUpgradeError, type UpgradeErrorKind } from '@passflow/core';
import { twoFactorSignInMethodLabels } from '@/utils/auth-error';
import type {
  AssuranceBar,
  UpgradeDialogCodeNotice,
  UpgradeDialogFactor,
  UpgradeDialogState,
  UpgradeFactorCodeContract,
  UpgradeFactorInput,
  UpgradeFactorType,
} from './types';

export type UpgradeChallengeSnapshot = {
  requiredLevel?: number;
  acrValues?: string;
  maxAge?: number;
  /** Digits in the user's authenticator code, from the challenge's `totp_digits`. Absent: not known. */
  totpDigits?: number;
};

export type UpgradeFactorSnapshot = {
  type: UpgradeFactorType;
  input: UpgradeFactorInput;
};

export type UpgradePromptSnapshot = {
  challenge: UpgradeChallengeSnapshot;
  /** Already ranked by `selectFactors`; index 0 is the suggested factor. */
  factors: readonly UpgradeFactorSnapshot[];
  previousError?: unknown;
};

export type UpgradeDialogLabels = Partial<Record<UpgradeFactorType, { label: string; hint?: string }>>;

/** How the flight ended, as the controller's outcome summary reports it (§13.4). */
export type UpgradeDialogOutcome =
  | { kind: 'elevated' }
  | { kind: 'insufficient'; obtained: AssuranceBar; required: AssuranceBar }
  | { kind: 'cancelled' }
  | { kind: 'failed'; error: unknown };

/** The code last asked for, and for which factor. `phase` is the notice it reads as. */
export type UpgradeDialogCodeSent = {
  factor: UpgradeFactorType;
  /** Masked address the code went to, e.g. `j***@e***.com`. */
  sentTo?: string;
  /** How many digits the code has. Absent: six. */
  digits?: number;
  phase: UpgradeDialogCodeNotice['kind'];
};

export type UpgradeDialogUiState = {
  selected?: UpgradeFactorType | null;
  busy?: boolean;
  showAlternatives?: boolean;
  /** Shown as the line under the code field while its factor is the selected one. */
  codeSent?: UpgradeDialogCodeSent | null;
  /** Why the last request for a new code was refused. Shown in place of the previous answer's error. */
  resendError?: string | null;
  /** The step-up runs on the hosted sign-in page (token-exchange mode). `busy` once the redirect has started. */
  redirect?: { busy: boolean };
};

export type UpgradeDialogHandlers = {
  onSelectFactor: (factor: UpgradeFactorType) => void;
  onToggleAlternatives: () => void;
  onSubmit: (code?: string) => void;
  onCancel: () => void;
  onDismiss: () => void;
  /** Asks for a new code for the factor. Offered only for a factor that sends one. */
  onResend?: (factor: UpgradeFactorType) => void;
  onRetry?: () => void;
  /** Sends the user to sign in again, from a state that offers it. */
  onSignIn?: () => void;
  /** Starts the hosted step-up, from the `redirect` state. */
  onRedirect?: () => void;
};

export type ToDialogStateInput = {
  prompt: UpgradePromptSnapshot | null;
  outcome?: UpgradeDialogOutcome;
  ui?: UpgradeDialogUiState;
  labels?: UpgradeDialogLabels;
  handlers: UpgradeDialogHandlers;
  testId?: string;
};

/**
 * How an elevation failure reads to the user. `rejected` is the retryable
 * wrong-answer case, which keeps the dialog open on the challenge.
 */
export type UpgradeDialogErrorKind =
  | 'rejected'
  | 'cancelled'
  | 'exhausted'
  | 'unsatisfiable'
  | 'unavailable'
  | 'transport'
  | 'insufficient'
  | 'session-changed'
  | 'rate-limited'
  | 'sign-in-required';

/** Each factor is named as the sign-in screens name it. */
export const DEFAULT_FACTOR_LABELS: Record<UpgradeFactorType, { label: string; hint?: string }> = {
  totp: { label: twoFactorSignInMethodLabels.totp, hint: 'Enter the code from your authenticator app' },
  passkey: { label: twoFactorSignInMethodLabels.passkey, hint: 'Confirm with your device' },
  recovery_codes: {
    label: twoFactorSignInMethodLabels.recovery_codes,
    hint: 'Enter one of your single-use recovery codes',
  },
  email_otp: { label: twoFactorSignInMethodLabels.email_otp, hint: 'Enter the code we emailed you' },
  sms_otp: { label: twoFactorSignInMethodLabels.sms_otp, hint: 'Enter the code we texted you' },
};

const CHALLENGE_REASON = 'This action needs extra verification';

/** The user holds no method that reaches what the action asks for. */
export const UPGRADE_NO_FACTOR_MESSAGE = 'To continue, set up a second factor for your account first.';

const LOGIN_FACTOR_NAMES: Partial<Record<UpgradeFactorType, string>> = { passkey: 'passkey', totp: 'authenticator app' };

/** The person has just logged in, and the action needs more. Names the factors on offer that a login can ask for. */
export const loginNotEnoughMessage = (offered: readonly UpgradeFactorType[]): string => {
  const names = offered.flatMap((type) => LOGIN_FACTOR_NAMES[type] ?? []);
  return `Your last login is not enough for this. Log in with your ${names.join(' or ') || 'second factor'}.`;
};

/** Token-exchange mode, and the redirect to the hosted sign-in did not start. */
export const UPGRADE_REDIRECT_FAILED_DETAIL = "The sign-in page for extra verification can't be opened.";

/** Extra verification cannot run at all, and the failure carries no sentence of its own. */
export const UPGRADE_UNAVAILABLE_DETAIL = "Extra verification isn't available right now. Try again later.";

/** The user's verification methods could not be read, so there is nothing to offer. */
export const UPGRADE_FACTORS_UNAVAILABLE_DETAIL = "We couldn't load your account's security settings. Try again later.";

/** No factor of this account reaches the bar. A fresh sign-in would not either, so nothing offers one. */
export const UPGRADE_UNSATISFIABLE_DETAIL =
  "This action needs a security level that isn't set up for this account. Add a passkey on this device, or contact customer support.";

const countOf = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? '' : 's'}`;

/**
 * A wait in seconds in the largest unit it reaches once rounded up: `90` is "2 minutes", and `3599`, which rounds up
 * to 60 minutes, is "1 hour".
 */
const waitDuration = (seconds: number): string => {
  if (seconds < 60) return countOf(seconds, 'second');
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return countOf(minutes, 'minute');
  const hours = Math.ceil(seconds / 3600);
  if (hours < 24) return countOf(hours, 'hour');
  return countOf(Math.ceil(seconds / 86400), 'day');
};

/** What the rate limit asks for: the wait, when the server named one, else its own text. */
export const upgradeRateLimitedMessage = (retryAfter: number | undefined, serverText: string | undefined): string =>
  retryAfter !== undefined
    ? `Too many attempts. Try again in ${waitDuration(retryAfter)}.`
    : (serverText ?? 'Too many attempts. Try again later.');

const sentTo = (line: string, address: string | undefined): string => (address ? `${line} to ${address}` : line);

/**
 * The line under the code field, or `null` when there is nothing to say yet. While a new code is being asked for it
 * still names the code already sent.
 */
export const upgradeCodeNoticeText = (notice: UpgradeDialogCodeNotice): string | null => {
  switch (notice.kind) {
    case 'requesting':
      return null;
    case 'sent':
    case 'sending':
      return sentTo('Code sent', notice.sentTo);
    case 'resent':
      return sentTo('New code sent', notice.sentTo);
    case 'unchanged':
      return 'Your code is still on its way';
  }
};

/** The factors whose code the server sends, so a new one can be asked for. */
const sendsCode = (type: UpgradeFactorType): boolean => type === 'email_otp' || type === 'sms_otp';

const toCodeNotice = (sent: UpgradeDialogCodeSent): UpgradeDialogCodeNotice =>
  sent.phase === 'unchanged' || sent.phase === 'requesting' ? { kind: sent.phase } : { kind: sent.phase, sentTo: sent.sentTo };

/** A one-time code typed into one box per digit. */
const otpCodeContract = (digits: number): UpgradeFactorCodeContract =>
  Object.freeze({
    entry: 'boxes',
    maxLength: digits,
    inputMode: 'numeric',
    autoComplete: 'one-time-code',
    autoCapitalize: 'off',
  });

/** An emailed or texted code whose length the server has not given is six digits, as at sign-in. */
const OTP_CODE_CONTRACT = otpCodeContract(6);

/**
 * An authenticator code whose length the server has not given: it is six or eight digits, so it goes into a text field
 * capped at eight, where a six-digit code simply types shorter. Boxes would have to guess the count, and too few boxes
 * would lock out a user whose app shows eight digits.
 */
const TOTP_CODE_CONTRACT: UpgradeFactorCodeContract = Object.freeze({
  entry: 'text',
  maxLength: 8,
  inputMode: 'numeric',
  autoComplete: 'one-time-code',
  autoCapitalize: 'off',
});

/**
 * Per-factor code contracts, keyed by the factor type, which is the only thing
 * about a factor the protocol guarantees.
 *
 * `recovery_codes` is the reason this table exists. The server generates them
 * at `DefaultRecoveryCodeLength` (12) from a 32-character alphanumeric charset,
 * 8 codes by default, and accepts a configured length anywhere in 10..16, so the cap is the server's
 * MAXIMUM — capping at the default would reject a valid code on a deployment
 * that raised it, and capping at six (the old single hardcoded number) rejected
 * every code on every deployment. A shorter configured code simply types
 * shorter; a cap can only ever do harm by being too small.
 *
 * `null` means the factor collects nothing typed: its proof comes from the
 * ceremony, so there is no field and no contract to state.
 */
export const UPGRADE_FACTOR_CODE_CONTRACTS: Readonly<{
  totp: UpgradeFactorCodeContract;
  email_otp: UpgradeFactorCodeContract;
  sms_otp: UpgradeFactorCodeContract;
  recovery_codes: UpgradeFactorCodeContract;
  passkey: null;
}> = Object.freeze({
  totp: TOTP_CODE_CONTRACT,
  email_otp: OTP_CODE_CONTRACT,
  sms_otp: OTP_CODE_CONTRACT,
  recovery_codes: Object.freeze({
    entry: 'text',
    maxLength: 16,
    inputMode: 'text',
    autoComplete: 'off',
    autoCapitalize: 'characters',
  }),
  passkey: null,
});

/**
 * The contract for a factor that collects a typed answer. A `'code'` factor the
 * table has no entry for falls back to the OTP shape rather than to no cap at
 * all, so an unknown future code factor is merely sub-optimal, never broken.
 */
const codeContractFor = (
  type: UpgradeFactorType,
  totpDigits: number | undefined,
  codeSent: UpgradeDialogCodeSent | null | undefined,
): UpgradeFactorCodeContract => {
  if (type === 'totp' && totpDigits !== undefined) return otpCodeContract(totpDigits);
  if (codeSent?.factor === type && codeSent.digits !== undefined) return otpCodeContract(codeSent.digits);
  return UPGRADE_FACTOR_CODE_CONTRACTS[type] ?? OTP_CODE_CONTRACT;
};

/**
 * Index 0 stays index 0: `selectFactors` already ranked the list, and ranking is not filtering. `totpDigits` is the
 * server's digit count for the authenticator code: known, the code gets that many boxes; absent, a text field.
 * `codeSent` gives the boxes of the emailed or texted code it is about.
 */
export const toDialogFactors = (
  factors: readonly UpgradeFactorSnapshot[],
  labels?: UpgradeDialogLabels,
  totpDigits?: number,
  codeSent?: UpgradeDialogCodeSent | null,
): UpgradeDialogFactor[] =>
  factors.map((factor) => {
    const fallback = DEFAULT_FACTOR_LABELS[factor.type];
    const override = labels?.[factor.type];
    const base = {
      type: factor.type,
      label: override?.label ?? fallback.label,
      hint: override?.hint ?? fallback.hint,
    };
    return factor.input === 'code'
      ? { ...base, input: 'code' as const, code: codeContractFor(factor.type, totpDigits, codeSent) }
      : { ...base, input: 'none' as const };
  });

const readString = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

const readRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;

/**
 * Every kind `@passflow/core` can classify, mapped to the panel the user sees.
 *
 * **The table routes by `kind`, never by `code`, and its totality is the
 * point.** Every classified transport failure carries the same fixed literal
 * `code === 'upgrade_transport'`, so routing by `code` would swallow the kinds
 * with their own route: a mistyped code (`wrong_code`, retryable) would land on
 * a terminal panel. Routing by `kind` through a `Record<UpgradeErrorKind, …>`
 * needs no catch-all and makes a missing route a TYPE error: a new kind added
 * to core cannot compile here until someone decides where it goes.
 *
 * `attempts_exhausted` is terminal. It is the controller's local attempt
 * budget being spent, so the challenge the server holds will never be accepted
 * again; routing it with the retryable kinds would re-prompt forever. It shares
 * the `exhausted` panel with the server's own `challenge_too_many_attempts`,
 * which settles the challenge the same way.
 */
const DIALOG_KIND_BY_UPGRADE_KIND: Readonly<Record<UpgradeErrorKind, UpgradeDialogErrorKind>> = Object.freeze({
  // Retryable: the user answers again, the prompt stays open (§3.3, §13.3).
  wrong_code: 'rejected',
  challenge_spent: 'rejected',
  not_registered: 'rejected',
  prepare_not_required: 'rejected',
  // Terminal.
  exhausted: 'exhausted',
  attempts_exhausted: 'exhausted',
  rate_limited: 'rate-limited',
  unavailable: 'unavailable',
  session_changed: 'session-changed',
  fatal: 'transport',
  protocol: 'transport',
  network: 'transport',
});

/**
 * Failures the prompt reports by rejecting. Core settles such a flight as `UpgradeCancelledError` with the failure on
 * `cause`, and each of these reads as its own panel rather than as a cancellation. Matched by name, so a duplicated
 * bundle still matches.
 */
const PROMPT_FAILURE_OUTCOMES: Readonly<Record<string, UpgradeDialogErrorKind>> = Object.freeze({
  UpgradeRedirectFailedError: 'unavailable',
  UpgradeUnavailableError: 'unavailable',
  UpgradeFactorsUnavailableError: 'transport',
  UpgradeSignInRequiredError: 'sign-in-required',
  UpgradeInsufficientError: 'insufficient',
});

/** The failure the prompt rejected with, when `record` is the cancellation that carries one. */
const promptFailureOf = (record: Record<string, unknown>): Record<string, unknown> | undefined => {
  const cause = readRecord(record.cause);
  const name = readString(cause?.name);
  return name !== undefined && Object.hasOwn(PROMPT_FAILURE_OUTCOMES, name) ? cause : undefined;
};

const isUpgradeErrorKind = (value: string | undefined): value is UpgradeErrorKind =>
  value !== undefined && Object.hasOwn(DIALOG_KIND_BY_UPGRADE_KIND, value);

/**
 * Whether the value carries enough HTTP fact for core's classifier to say
 * anything at all. Without one of these, `classifyUpgradeError` would read the
 * value as a network failure, so a stray non-protocol object would be reported
 * to the user as a transport outcome it has no evidence for.
 */
const hasTransportFacts = (record: Record<string, unknown>): boolean =>
  typeof record.status === 'number' || typeof record.id === 'string' || readRecord(record.response) !== undefined;

/**
 * The kind, as core determines it. The dialog states no kinds of its own.
 *
 * The already-tagged `kind` is read FIRST, and that order is load-bearing:
 * `classifyUpgradeError` passes a `UpgradeTransportError` through by
 * `instanceof`, which fails across a duplicated bundle or a structured clone,
 * and re-classifying an already-classified error by its bare status re-buckets
 * a `wrong_code` 401 into `session_changed`. The string is validated against
 * the route table, so a kind core does not know still falls through to the
 * classifier.
 */
const upgradeKindOf = (error: unknown, record: Record<string, unknown>): UpgradeErrorKind | undefined => {
  const tagged = readString(record.kind);
  if (isUpgradeErrorKind(tagged)) return tagged;
  if (!hasTransportFacts(record)) return undefined;
  // `'refresh'` is the commit round: the dialog only ever sees a failure that
  // already travelled through a flight, and the one round-dependent id
  // (`token.invalid`) means a session change there, which is the terminal
  // reading and the safe one for an un-tagged error.
  return classifyUpgradeError(error, 'refresh').kind;
};

/**
 * How a failure reads to the user, as the dialog's own vocabulary.
 *
 * Named `dialogOutcomeFromError`, not `classifyUpgradeError`: that name belongs
 * to `@passflow/core`, and holding it here shadowed core's symbol in the
 * package's own star exports, which made the real classifier unreachable to
 * consumers. This function decides nothing about what the error IS — core's
 * classifier does — only which panel that kind is shown on.
 *
 * The dedicated error classes are matched before the kind table because they
 * are not transport failures at all: they carry no `kind`, and core's
 * classifier has nothing to say about them.
 */
export const dialogOutcomeFromError = (error: unknown): UpgradeDialogErrorKind => {
  const record = readRecord(error);
  if (!record) return 'rejected';
  const code = readString(record.code);
  const name = readString(record.name);

  const failure = readString(promptFailureOf(record)?.name);
  if (failure !== undefined) return PROMPT_FAILURE_OUTCOMES[failure] ?? 'transport';
  if (code === 'upgrade_cancelled' || name === 'UpgradeCancelledError' || record.cancelled === true) return 'cancelled';
  if (code === 'upgrade_sign_in_required' || name === 'UpgradeSignInRequiredError') return 'sign-in-required';
  if (code === 'upgrade_unsatisfiable' || name === 'UpgradeUnsatisfiableError') return 'unsatisfiable';
  if (code === 'upgrade_unavailable' || name === 'UpgradeUnavailableError') return 'unavailable';
  if (code === 'upgrade_exhausted' || name === 'UpgradeExhaustedError') return 'exhausted';
  if (code === 'upgrade_insufficient' || name === 'UpgradeInsufficientError') return 'insufficient';
  if (code === 'upgrade_session_changed' || name === 'UpgradeSessionChangedError') return 'session-changed';

  const kind = upgradeKindOf(error, record);
  // Nothing identifiable: keep the prompt open rather than inventing a terminal
  // outcome. The controller's attempt budget bounds the re-prompting.
  return kind === undefined ? 'rejected' : DIALOG_KIND_BY_UPGRADE_KIND[kind];
};

export const readAssuranceBar = (value: unknown): AssuranceBar | undefined => {
  const record = readRecord(value);
  if (!record) return undefined;
  const bar: AssuranceBar = {};
  if (typeof record.acrValues === 'string') bar.acrValues = record.acrValues;
  if (typeof record.level === 'number') bar.level = record.level;
  if (typeof record.maxAge === 'number') bar.maxAge = record.maxAge;
  return bar.acrValues === undefined && bar.level === undefined && bar.maxAge === undefined ? undefined : bar;
};

/** Human wording for a bar, on whichever axis it constrains. */
export const describeAssuranceBar = (bar?: AssuranceBar): string => {
  if (!bar) return 'an unknown level';
  const parts: string[] = [];
  if (bar.level !== undefined) parts.push(`AAL${bar.level}`);
  else if (bar.acrValues) parts.push(`acr ${bar.acrValues}`);
  if (bar.maxAge !== undefined) parts.push(`verified within ${bar.maxAge}s`);
  return parts.length > 0 ? parts.join(', ') : 'an unknown level';
};

const challengeBar = (challenge: UpgradeChallengeSnapshot): AssuranceBar | undefined =>
  readAssuranceBar({
    acrValues: challenge.acrValues,
    level: challenge.requiredLevel,
    maxAge: challenge.maxAge,
  });

/** The error's own sentence; for a failure the prompt reported, that failure's sentence. */
const errorMessage = (error: unknown, fallback: string): string => {
  const record = readRecord(error);
  const shown = record === undefined ? undefined : (promptFailureOf(record) ?? record);
  return readString(shown?.message) ?? fallback;
};

/**
 * Why a new code was not sent. A rate limit says how long to wait; every other
 * failure reads as one sentence, so transport text never reaches the dialog.
 */
export const upgradeResendErrorMessage = (error: unknown): string => {
  const record = readRecord(error);
  if (record && upgradeKindOf(error, record) === 'rate_limited') {
    const retryAfter = typeof record.retryAfter === 'number' ? record.retryAfter : undefined;
    return upgradeRateLimitedMessage(retryAfter, readString(record.message));
  }
  return "We couldn't send a new code. Try again later.";
};

const terminalFromError = (input: ToDialogStateInput, error: unknown): UpgradeDialogState => {
  const { handlers, testId } = input;
  switch (dialogOutcomeFromError(error)) {
    case 'cancelled':
      return {
        kind: 'cancelled',
        message: 'Verification cancelled',
        detail: 'The action that needed extra verification was not completed.',
        testId,
        onDismiss: handlers.onDismiss,
      };
    case 'exhausted':
      return {
        kind: 'exhausted',
        message: 'Too many attempts',
        detail: errorMessage(error, 'No attempts are left for this verification. Start the action again to retry.'),
        testId,
        onDismiss: handlers.onDismiss,
      };
    case 'unsatisfiable':
      return {
        kind: 'unsatisfiable',
        message: "Extra security isn't set up",
        detail: UPGRADE_UNSATISFIABLE_DETAIL,
        required: input.prompt ? challengeBar(input.prompt.challenge) : undefined,
        testId,
        onDismiss: handlers.onDismiss,
      };
    case 'rate-limited': {
      const record = readRecord(error);
      const retryAfter = typeof record?.retryAfter === 'number' ? record.retryAfter : undefined;
      return {
        kind: 'exhausted',
        message: upgradeRateLimitedMessage(retryAfter, readString(record?.message)),
        testId,
        onDismiss: handlers.onDismiss,
      };
    }
    case 'sign-in-required':
      // `UpgradeProvider` shows no dialog for it: it sends the user to sign in.
      return {
        kind: 'cancelled',
        message: 'Sign in again to continue',
        detail: 'Only a fresh sign-in can verify this action.',
        testId,
        onDismiss: handlers.onDismiss,
      };
    case 'unavailable':
      return {
        kind: 'unavailable',
        message: 'Verification is unavailable',
        detail: errorMessage(error, UPGRADE_UNAVAILABLE_DETAIL),
        testId,
        onDismiss: handlers.onDismiss,
      };
    case 'session-changed':
      return {
        kind: 'cancelled',
        message: 'Verification stopped',
        detail: errorMessage(error, 'Your session changed while verifying, so the request was abandoned.'),
        testId,
        onDismiss: handlers.onDismiss,
      };
    case 'insufficient': {
      const thrown = readRecord(error);
      const record = thrown && (promptFailureOf(thrown) ?? thrown);
      return {
        kind: 'insufficient',
        message: errorMessage(error, 'Verified, but not enough for this action'),
        obtained: readAssuranceBar(record?.obtained) ?? {},
        required: readAssuranceBar(record?.required) ?? {},
        testId,
        onSignIn: handlers.onSignIn,
        onDismiss: handlers.onDismiss,
      };
    }
    default:
      return {
        kind: 'transport',
        message: 'Verification could not be completed',
        detail: errorMessage(error, 'The verification request failed before it reached the server.'),
        retryable: readRecord(error)?.retryable === true,
        testId,
        onRetry: handlers.onRetry,
        onDismiss: handlers.onDismiss,
      };
  }
};

/**
 * The single projection. A terminal `outcome` always wins over an open prompt;
 * a prompt in redirect mode asks to continue on the hosted sign-in page;
 * an empty offered factor list is `no-factor`; a `busy`
 * ceremony with no code to type is `working`; everything else is the challenge.
 */
export const toDialogState = (input: ToDialogStateInput): UpgradeDialogState => {
  const { prompt, outcome, ui, labels, handlers, testId } = input;

  if (outcome) {
    switch (outcome.kind) {
      case 'elevated':
        return {
          kind: 'success',
          message: 'Verification complete',
          detail: 'Your request is continuing.',
          testId,
          // The happy path must clear itself: §13.4's "reports success and
          // closes". Without this the modal's focus trap covers the app after
          // every elevation.
          onDismiss: handlers.onDismiss,
        };
      case 'insufficient':
        return {
          kind: 'insufficient',
          message: `Verified to ${describeAssuranceBar(outcome.obtained)}; this action requires ${describeAssuranceBar(outcome.required)}`,
          obtained: outcome.obtained,
          required: outcome.required,
          detail: 'The elevation succeeded but the action was challenged again. Nothing was completed.',
          testId,
          onSignIn: handlers.onSignIn,
          onDismiss: handlers.onDismiss,
        };
      case 'cancelled':
        return {
          kind: 'cancelled',
          message: 'Verification cancelled',
          detail: 'The action that needed extra verification was not completed.',
          testId,
          onDismiss: handlers.onDismiss,
        };
      default:
        return terminalFromError(input, outcome.error);
    }
  }

  if (!prompt) {
    return {
      kind: 'working',
      message: 'Preparing verification…',
      testId,
      onCancel: handlers.onCancel,
    };
  }

  const previousKind = prompt.previousError === undefined ? undefined : dialogOutcomeFromError(prompt.previousError);
  if (previousKind !== undefined && previousKind !== 'rejected') {
    return terminalFromError(input, prompt.previousError);
  }

  if (ui?.redirect && handlers.onRedirect) {
    return {
      kind: 'redirect',
      message: "Confirm it's you on the sign-in page",
      detail: "You'll come back here afterwards. Then try the action again.",
      busy: ui.redirect.busy,
      testId,
      onContinue: handlers.onRedirect,
      onCancel: handlers.onCancel,
    };
  }

  const factors = toDialogFactors(prompt.factors, labels, prompt.challenge.totpDigits, ui?.codeSent);
  const suggested = factors[0];

  // Nothing the user holds can answer the prompt. Close answers it as a cancellation, so the caller is not left waiting.
  if (suggested === undefined) {
    return {
      kind: 'no-factor',
      message: UPGRADE_NO_FACTOR_MESSAGE,
      testId,
      onDismiss: handlers.onCancel,
    };
  }

  const selected = factors.find((factor) => factor.type === ui?.selected)?.type ?? suggested.type;
  const active = factors.find((factor) => factor.type === selected);
  const busy = ui?.busy === true;
  const codeSent = ui?.codeSent?.factor === selected ? ui.codeSent : undefined;
  const { onResend } = handlers;

  if (busy && active?.input === 'none') {
    return {
      kind: 'working',
      message: 'Waiting for your passkey…',
      detail: 'Follow the prompt from your device to confirm it is you.',
      testId,
      onCancel: handlers.onCancel,
    };
  }

  return {
    kind: 'challenge',
    factors,
    selected,
    reason: CHALLENGE_REASON,
    busy,
    error:
      ui?.resendError ?? (previousKind === 'rejected' ? errorMessage(prompt.previousError, 'Wrong code. Try again.') : null),
    errorAbout: ui?.resendError ? 'resend' : 'code',
    showAlternatives: ui?.showAlternatives === true,
    testId,
    codeNotice: codeSent ? toCodeNotice(codeSent) : undefined,
    onResend: onResend && sendsCode(selected) ? () => onResend(selected) : undefined,
    onSelectFactor: handlers.onSelectFactor,
    onToggleAlternatives: handlers.onToggleAlternatives,
    onSubmit: handlers.onSubmit,
    onCancel: handlers.onCancel,
  };
};

/**
 * What Escape and an overlay click mean in each state. Cancellation must reach
 * the controller or the caller's promise hangs (§8.1), so this is never a bare
 * close; `success` has nothing to cancel, so it closes instead of cancelling —
 * returning `undefined` there made Escape and the overlay inert on the one
 * state every user reaches.
 */
export const upgradeDialogDismissHandler = (state: UpgradeDialogState): (() => void) | undefined => {
  switch (state.kind) {
    case 'challenge':
      return state.onCancel;
    case 'working':
      return state.onCancel;
    case 'redirect':
      return state.busy ? undefined : state.onCancel;
    default:
      return state.onDismiss;
  }
};
