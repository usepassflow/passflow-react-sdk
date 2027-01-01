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
    "You've reached this month's limit of text messages. Use another way if you have one, or contact the service.",
  ],
  ['password.reject.compromised', 'This password was found in a data breach. Choose another one.'],
]);

const tooManyTriesMessage = (error: unknown): string => {
  const { retryAfter } = error as { retryAfter?: number };
  return retryAfter ? `Too many tries. Try again in ${waitFor(retryAfter)}.` : 'Too many tries. Try again later.';
};

const messageFor = (error: unknown): string => {
  const ownId = serverErrorIdFrom(error);
  const status = serverErrorStatusFrom(error);
  // Core's ID for an answer without one. With a 404 it is a server that has no account recovery.
  const isNoRoute = status === 404 && ownId === 'error.recovery.failed';
  const id = isNoRoute ? ACCOUNT_RECOVERY_NOT_OFFERED_ERROR_ID : ownId;
  const known = RECOVERY_COPY.get(id) ?? antiBotErrorMessageFrom(error);
  if (known) return known;
  if (String(id).startsWith('password.')) return "This password doesn't meet the rules. Choose another one.";
  if (status === 429) return tooManyTriesMessage(error);
  if (status === 0) return approvalConnectionMessage;
  return serverMessageFor(error) ?? approvalUnknownErrorMessage;
};

/** What a failed recovery call means for the page. The server's raw text is never shown. `isToken`: it sent an administrator's token. */
export const accountRecoveryFailureFrom = (error: unknown, isToken = false): AccountRecoveryFailure => {
  const id = serverErrorIdFrom(error);
  if (isToken && id === ACCOUNT_RECOVERY_PROOF_INVALID_ERROR_ID) {
    return { kind: 'message', text: 'That token is wrong or no longer works. Ask your administrator for a new one.' };
  }
  if (id === ACCOUNT_RECOVERY_SESSION_ENDED_ERROR_ID) return { kind: 'ended' };
  if (id === ACCOUNT_RECOVERY_INCOMPLETE_ERROR_ID) return { kind: 'incomplete' };
  return { kind: 'message', text: messageFor(error) };
};

/** Passflow did not answer, so it may have done what was asked. */
export const hasNoAnswer = (error: unknown): boolean =>
  serverErrorIdFrom(error) === SERVICE_UNAVAILABLE_ERROR_ID || serverErrorStatusFrom(error) === 0;

/** The browser gives the same error for a closed prompt and for a device that cannot check the person. */
export const passkeyNotCreatedMessage = (offersPassword: boolean): string =>
  `The passkey wasn't created. It needs your fingerprint, face or PIN. Try again${offersPassword ? ' or set a password' : ', or use another device'}.`;

/** The passkey was not saved, and a new one can be. The device may have made it. */
const PASSKEY_AGAIN_IDS: ReadonlySet<unknown> = new Set([
  'error.otp.already.used',
  'error.passkey.assertion.invalid',
  'error.passkey.invalid.strategy',
]);

/** Another try gets the same answer. */
const NO_PASSKEY_HERE_IDS: ReadonlySet<unknown> = new Set([
  'error.passkey.rp.not.allowed.for.app',
  'error.request.challenge.unsupported.by.app',
]);

/** The text for a passkey that was refused or not made, else `undefined`. The recovery goes on. */
export const passkeyRefusedMessage = (error: unknown, offersPassword: boolean): string | undefined => {
  const id = serverErrorIdFrom(error);
  // Without an id it is the browser's own error, such as a closed prompt.
  if (id === undefined) return passkeyNotCreatedMessage(offersPassword);
  if (PASSKEY_AGAIN_IDS.has(id)) return `The passkey wasn't saved. Try again${offersPassword ? ' or set a password' : ''}.`;
  if (id === 'error.otp.expired') return 'That took too long. Try again.';
  if (!NO_PASSKEY_HERE_IDS.has(id)) return undefined;
  return `A passkey can't be set up on this page. ${offersPassword ? 'Set a password.' : 'Contact the service.'}`;
};
