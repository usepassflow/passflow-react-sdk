import type { TwoFactorSendRefusalChallenge } from '@passflow/core';

/**
 * What a refused code send says about the sign-in: its challenge id, which the switch to another method takes, the
 * refused method (`suggested_method`) and the methods still on offer. No code is pending under it.
 */
export type TwoFactorRefusedChallenge = TwoFactorSendRefusalChallenge;

/**
 * Types of 2FA errors with different handling strategies
 */
export type TwoFactorErrorType =
  | 'expired' // The sign-in is over: the user signs in again
  | 'rate_limited' // Too many attempts: the user signs in again later
  | 'invitation_refused' // The server refused the invitation: the user signs in again without it
  | 'not_enabled' // 2FA not enabled for user (show persistent error)
  | 'invalid_code' // Wrong code entered (allow retry)
  | 'sms_quota' // No text was sent: the monthly quota is spent; another method still works
  | 'send_limited' // No code was sent: try again after `retryAfter` seconds
  | 'send_refused' // No code was sent: the server's message says why; another method still works
  | 'code_expired' // The emailed or texted code no longer works: send a new one
  | 'generic'; // Other errors (show error with retry)

/** The error types that end the sign-in: only a new one goes on. */
export type TwoFactorEndedType = Extract<TwoFactorErrorType, 'expired' | 'rate_limited' | 'invitation_refused'>;

/**
 * Structured error information for 2FA errors
 */
export type TwoFactorError = {
  type: TwoFactorErrorType;
  message: string;
  isRecoverable: boolean; // Can user recover without admin intervention?
  /** `send_limited`: seconds until a code can be sent again, when the server said. */
  retryAfter?: number;
  /**
   * `sms_quota`, `send_limited` and `send_refused`: what a refused code send said about the sign-in, from servers that
   * send it. `send_refused` always has it: it is any other refusal that names the challenge.
   */
  challenge?: TwoFactorRefusedChallenge;
};
