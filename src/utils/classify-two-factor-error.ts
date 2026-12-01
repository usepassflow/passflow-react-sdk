import type { TwoFactorChallengeResponse } from '@passflow/core';
import type { TwoFactorError, TwoFactorErrorType } from '@/types/two-factor-errors';
import {
  enrollmentFailureFrom,
  serverErrorIdFrom,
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
      return 'generic';
  }
};

const fieldOf = (error: unknown, field: string): unknown =>
  typeof error === 'object' && error !== null ? (error as Record<string, unknown>)[field] : undefined;

const retryAfterOf = (error: unknown): number | undefined => {
  const value = fieldOf(error, 'retryAfter');
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
};

/** The sign-in's live challenge a send refusal carries, from servers that send it. */
const challengeOf = (error: unknown): TwoFactorChallengeResponse | undefined => {
  const value = fieldOf(error, 'challenge');
  const id = fieldOf(value, 'challenge_id');
  return typeof id === 'string' && id !== '' && typeof fieldOf(value, 'method') === 'string'
    ? (value as TwoFactorChallengeResponse)
    : undefined;
};

/**
 * Classify a 2FA error from the error itself, not its message: the server localises messages.
 */
export function classifyTwoFactorError(error: unknown): TwoFactorError {
  const type = errorTypeOf(error);
  const classified: TwoFactorError = {
    type,
    message: (error as Error | null)?.message ?? twoFactorTryAgainMessage,
    isRecoverable: type !== 'not_enabled',
  };
  if (type === 'send_limited') {
    const retryAfter = retryAfterOf(error);
    if (retryAfter !== undefined) classified.retryAfter = retryAfter;
  }
  if (type === 'sms_quota' || type === 'send_limited') {
    const challenge = challengeOf(error);
    if (challenge) classified.challenge = challenge;
  }
  return classified;
}

/** No further code can be taken on the screen: only the way back to sign in is left. */
export const isTerminalTwoFactorError = (type: TwoFactorErrorType | undefined): boolean =>
  type === 'not_enabled' || type === 'expired' || type === 'rate_limited';

/**
 * Get user-friendly error message based on error type
 */
export function getUserFriendlyErrorMessage(error: TwoFactorError): string {
  switch (error.type) {
    case 'expired':
      return twoFactorSignInOverMessage;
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
