import type { TwoFactorMethod } from '@passflow/core';
import type {
  TwoFactorEndedType,
  TwoFactorError,
  TwoFactorErrorType,
  TwoFactorRefusedChallenge,
} from '@/types/two-factor-errors';
import {
  appRefusalMessageFrom,
  enrollmentFailureFrom,
  finishElsewhereMessage,
  finishElsewhereMessageFrom,
  invitationErrorMessageFrom,
  serverErrorIdFrom,
  setupErrorMessageFrom,
  twoFactorCodeExpiredMessage,
  twoFactorNotEnabledMessage,
  twoFactorRateLimitedMessage,
  twoFactorSendLimitedMessage,
  twoFactorSignInOverMessage,
  twoFactorSmsQuotaMessage,
  twoFactorTryAgainMessage,
  twoFactorWrongCodeMessage,
} from './auth-error';

const errorTypeOf = (error: unknown): TwoFactorErrorType => {
  if (serverErrorIdFrom(error) === 'error.2fa.not_enabled') return 'not_enabled';

  switch (enrollmentFailureFrom(error)) {
    case 'over':
      return 'expired';
    case 'rate_limited':
      return 'rate_limited';
    case 'sms_quota':
      return 'sms_quota';
    case 'send_limited':
      return 'send_limited';
    case 'code_expired':
      return 'code_expired';
    case 'wrong_code':
      return 'invalid_code';
    default:
      return invitationErrorMessageFrom(error) === null ? 'generic' : 'invitation_refused';
  }
};

const fieldOf = (error: unknown, field: string): unknown =>
  typeof error === 'object' && error !== null ? (error as Record<string, unknown>)[field] : undefined;

const retryAfterOf = (error: unknown): number | undefined => {
  const value = fieldOf(error, 'retryAfter');
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
};

/** What a send refusal says about the sign-in, from servers that send it. */
const challengeOf = (error: unknown): TwoFactorRefusedChallenge | undefined => {
  const value = fieldOf(error, 'challenge');
  const id = fieldOf(value, 'challenge_id');
  if (typeof id !== 'string' || id === '') return undefined;
  const suggested = fieldOf(value, 'suggested_method');
  const alternatives = fieldOf(value, 'alternative_methods');
  return {
    challenge_id: id,
    ...(typeof suggested === 'string' ? { suggested_method: suggested as TwoFactorMethod } : {}),
    ...(Array.isArray(alternatives)
      ? { alternative_methods: alternatives.filter((m): m is TwoFactorMethod => typeof m === 'string') }
      : {}),
  };
};

/**
 * Classify a 2FA error from the error itself, not its message: the server localises messages.
 */
export function classifyTwoFactorError(error: unknown): TwoFactorError {
  const known = errorTypeOf(error);
  const challenge = challengeOf(error);
  // Any other refused send that names the challenge is not the end: no code went out, the other methods still work. A
  // sign-in that is over stays over, whatever the answer names.
  const type = challenge && (known === 'generic' || known === 'rate_limited') ? 'send_refused' : known;
  const classified: TwoFactorError = {
    type,
    message:
      setupErrorMessageFrom(error) ??
      invitationErrorMessageFrom(error) ??
      finishElsewhereMessageFrom(error) ??
      appRefusalMessageFrom(error) ??
      ((error as Error | null)?.message || twoFactorTryAgainMessage),
    isRecoverable: type !== 'not_enabled',
  };
  if (type === 'send_limited') {
    const retryAfter = retryAfterOf(error);
    if (retryAfter !== undefined) classified.retryAfter = retryAfter;
  }
  if (challenge && (type === 'sms_quota' || type === 'send_limited' || type === 'send_refused')) {
    classified.challenge = challenge;
  }
  return classified;
}

/** The sign-in is over: no code, method or retry goes on from here. */
export const endsTwoFactorSignIn = (type: TwoFactorErrorType | undefined): type is TwoFactorEndedType =>
  type === 'expired' || type === 'rate_limited' || type === 'invitation_refused';

/** No further code can be taken on the screen: only the way back to sign in is left. */
export const isTerminalTwoFactorError = (type: TwoFactorErrorType | undefined): boolean =>
  type === 'not_enabled' || endsTwoFactorSignIn(type);

/**
 * Get user-friendly error message based on error type
 */
export function getUserFriendlyErrorMessage(error: TwoFactorError): string {
  switch (error.type) {
    case 'expired':
      return error.message === finishElsewhereMessage ? finishElsewhereMessage : twoFactorSignInOverMessage;
    case 'rate_limited':
      return twoFactorRateLimitedMessage;
    case 'not_enabled':
      return twoFactorNotEnabledMessage;
    case 'invalid_code':
      return twoFactorWrongCodeMessage;
    case 'sms_quota':
      return twoFactorSmsQuotaMessage;
    case 'send_limited':
      return twoFactorSendLimitedMessage(error.retryAfter);
    case 'code_expired':
      return twoFactorCodeExpiredMessage;
    default:
      return error.message;
  }
}
