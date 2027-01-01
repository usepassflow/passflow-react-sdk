import {
  ACCOUNT_RECOVERY_INCOMPLETE_ERROR_ID,
  ACCOUNT_RECOVERY_NOT_OFFERED_ERROR_ID,
  ACCOUNT_RECOVERY_PASSKEY_NOT_VERIFIED_ERROR_ID,
  ACCOUNT_RECOVERY_PROOF_INVALID_ERROR_ID,
  ACCOUNT_RECOVERY_SESSION_ENDED_ERROR_ID,
  SERVICE_UNAVAILABLE_ERROR_ID,
  TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID,
} from '@passflow/core';
import {
  antiBotErrorMessageFrom,
  approvalConnectionMessage,
  approvalUnknownErrorMessage,
  serverErrorIdFrom,
  serverErrorStatusFrom,
  serverMessageFor,
  waitFor,
} from './auth-error';

/** `incomplete`: the new login is saved, but an old one may still work. */
export type AccountRecoveryFailure = { kind: 'ended' } | { kind: 'incomplete' } | { kind: 'message'; text: string };

const RECOVERY_COPY: ReadonlyMap<unknown, string> = new Map([
  [ACCOUNT_RECOVERY_PROOF_INVALID_ERROR_ID, 'That code is wrong or no longer works.'],
  [ACCOUNT_RECOVERY_NOT_OFFERED_ERROR_ID, 'This service does not offer this way to recover an account.'],
  [
    ACCOUNT_RECOVERY_PASSKEY_NOT_VERIFIED_ERROR_ID,
    'This passkey did not check that it is you. Create one that asks for your fingerprint, face or PIN.',
  ],
  [
    TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID,
    "You've reached this month's limit of text messages. Use another way, or try again next month.",
  ],
  ['password.reject.compromised', 'This password was found in a data breach. Choose another one.'],
]);

const tooManyTriesMessage = (error: unknown): string => {
  const { retryAfter } = error as { retryAfter?: number };
  return retryAfter ? `Too many tries. Try again in ${waitFor(retryAfter)}.` : 'Too many tries. Try again later.';
};

const messageFor = (error: unknown): string => {
  const id = serverErrorIdFrom(error);
  const known = RECOVERY_COPY.get(id) ?? antiBotErrorMessageFrom(error);
  if (known) return known;
  if (String(id).startsWith('password.')) return "This password doesn't meet the rules. Choose another one.";
  const status = serverErrorStatusFrom(error);
  if (status === 429) return tooManyTriesMessage(error);
  if (status === 0) return approvalConnectionMessage;
  return serverMessageFor(error) ?? approvalUnknownErrorMessage;
};

/** What a failed recovery call means for the page. The server's raw text is never shown. */
export const accountRecoveryFailureFrom = (error: unknown): AccountRecoveryFailure => {
  const id = serverErrorIdFrom(error);
  if (id === ACCOUNT_RECOVERY_SESSION_ENDED_ERROR_ID) return { kind: 'ended' };
  if (id === ACCOUNT_RECOVERY_INCOMPLETE_ERROR_ID) return { kind: 'incomplete' };
  return { kind: 'message', text: messageFor(error) };
};

/** Passflow did not answer, so it may have done what was asked. */
export const hasNoAnswer = (error: unknown): boolean =>
  serverErrorIdFrom(error) === SERVICE_UNAVAILABLE_ERROR_ID || serverErrorStatusFrom(error) === 0;

export const passkeyNotCreatedMessage = (offersPassword: boolean): string =>
  `The passkey wasn't created. Try again${offersPassword ? ' or set a password' : ''}.`;

/** The passkey was not saved, and a new one can be. */
const PASSKEY_AGAIN_IDS: ReadonlySet<unknown> = new Set([
  // Without an id it is the browser's own error, such as a closed prompt.
  undefined,
  'error.otp.already.used',
  'error.passkey.assertion.invalid',
  'error.passkey.invalid.strategy',
  'error.request.challenge.unsupported.by.app',
]);

/** The text for a passkey that was refused or not made, else `undefined`. The recovery goes on. */
export const passkeyRefusedMessage = (error: unknown, offersPassword: boolean): string | undefined => {
  const id = serverErrorIdFrom(error);
  if (PASSKEY_AGAIN_IDS.has(id)) return passkeyNotCreatedMessage(offersPassword);
  if (id === 'error.otp.expired') return 'That took too long. Try again.';
  if (id !== 'error.passkey.rp.not.allowed.for.app') return undefined;
  return `A passkey can't be set up on this page. ${offersPassword ? 'Set a password.' : 'Contact the service.'}`;
};
