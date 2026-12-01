import type { TwoFactorMethod } from '@passflow/core';

/**
 * What a refused code send says about the sign-in: its challenge id, which the switch to another method takes, and the
 * methods still on offer. No code is pending under it.
 */
export type TwoFactorRefusedChallenge = {
  challenge_id: string;
  /** The method whose code was refused. */
  suggested_method?: TwoFactorMethod;
  /** The other methods; never the refused one. */
  alternative_methods?: TwoFactorMethod[];
};

/**
 * Types of 2FA errors with different handling strategies
 */
export type TwoFactorErrorType =
  | 'expired' // The sign-in is over: the user signs in again
  | 'rate_limited' // Too many attempts: the user signs in again later
  | 'not_enabled' // 2FA not enabled for user (show persistent error)
  | 'invalid_code' // Wrong code entered (allow retry)
  | 'sms_quota' // No text was sent: the monthly quota is spent; another method still works
  | 'send_limited' // No code was sent: try again after `retryAfter` seconds
  | 'code_expired' // The emailed or texted code no longer works: send a new one
  | 'generic'; // Other errors (show error with retry)

/**
 * Structured error information for 2FA errors
 */
export type TwoFactorError = {
  type: TwoFactorErrorType;
  message: string;
  isRecoverable: boolean; // Can user recover without admin intervention?
  /** `send_limited`: seconds until a code can be sent again, when the server said. */
  retryAfter?: number;
  /** `sms_quota` and `send_limited`: what the refusal said about the sign-in, from servers that send it. */
  challenge?: TwoFactorRefusedChallenge;
};
