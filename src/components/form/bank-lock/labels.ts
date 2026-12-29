import {
  BANK_LOCK_KEY_STEP_UP_REQUIRED_ERROR_ID,
  type BankLockActor,
  type BankLockCancel,
  type BankLockRequest,
  type BankLockResult,
  type BankLockState,
} from '@passflow/core';
import { serverFailureMessageFrom, twoFactorTryAgainMessage } from '@/utils/auth-error';
import type { BankLockFailure } from '@/utils/bank-lock';
import { isText } from '@/utils/is-text';
import { personChangedMessage } from '@/utils/same-person';

// The words of the two bank-lock pages. An id the tables do not know shows as itself.

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** One of the server's RFC 3339 times for reading. A string that is no date shows as itself. */
export const formatBankLockTime = (time: string): string => {
  const date = new Date(time);
  return Number.isNaN(date.getTime()) ? time : timeFormat.format(date);
};

export const bankLockRequestTitle = 'Locked change';
export const bankLockKeysTitle = 'Bank-lock keys';

export const bankLockLoadingMessage = 'Loading…';
export const bankLockTouchKeyMessage = 'Touch your security key.';
export const bankLockNotConfiguredMessage = 'Bank lock is not available on this server.';
export const bankLockTryAgainLabel = 'Try again';
export const bankLockBackLabel = 'Back';

export const bankLockRequestWords = {
  loadFailed: "We couldn't load this request.",
  notFound: 'Request not found.',
  rows: {
    tenant: 'Tenant',
    askedBy: 'Asked by',
    invitation: 'Invitation',
    expires: 'Expires',
    wait: 'Wait before it runs',
    runs: 'Runs',
    signedBy: 'Signed by',
    vetoes: 'Vetoes',
    result: 'Result',
  },
  changeLabel: 'Change',
  hashLabel: 'Hash',
  signLabel: 'Sign with security key',
  addKeyLabel: 'Add a bank-lock key',
  vetoLabel: 'Veto',
  withdrawLabel: 'Withdraw',
  rejectLabel: 'Reject',
  signed: 'Signed.',
  vetoed: 'Vetoed.',
  executed: 'The change was made.',
  sign: {
    message: 'Check the hash, then use your security key.',
    confirmLabel: 'Use security key',
    cancelLabel: bankLockBackLabel,
    busyMessage: bankLockTouchKeyMessage,
  },
  veto: {
    message: 'Veto this change? It will never run.',
    confirmLabel: 'Veto',
    cancelLabel: bankLockBackLabel,
  },
  withdraw: {
    message: 'Withdraw this request? It will never run.',
    confirmLabel: 'Withdraw',
    cancelLabel: bankLockBackLabel,
  },
  reject: {
    message: 'Reject this request? It will never run.',
    confirmLabel: 'Reject',
    cancelLabel: bankLockBackLabel,
  },
  origin: {
    message: 'Approve on the Passflow page.',
    linkLabel: 'Open the Passflow page',
    backLabel: bankLockBackLabel,
  },
  stepUp: {
    message: "Confirm it's you on the Passflow page.",
    linkLabel: 'Open the Passflow page',
    backLabel: bankLockBackLabel,
  },
} as const;

export const bankLockKeysWords = {
  loadFailed: "We couldn't load your keys.",
  listLabel: bankLockKeysTitle,
  empty: 'No bank-lock keys yet.',
  nameLabel: 'Key name (optional)',
  addLabel: 'Add a key',
  removeLabel: 'Remove',
  continueLabel: 'Continue',
  cancelLabel: 'Cancel',
  doneLabel: 'Done',
  backToRequest: 'Back to the request',
  unusable: "Can't sign on this server",
  remove: {
    confirmLabel: 'Remove',
    cancelLabel: bankLockBackLabel,
  },
  origin: {
    message: 'Add the key on the Passflow page.',
    backLabel: bankLockBackLabel,
  },
} as const;

const ACTIONS: Readonly<Record<string, string>> = {
  'tenant.update': 'Change the tenant',
  'tenant.delete': 'Delete the tenant',
  'tenant.member.remove': 'Remove a member from the tenant',
  'role.create': 'Create a role',
  'role.update': 'Change a role',
  'role.delete': 'Delete a role',
  'group.create': 'Create a group',
  'group.update': 'Change a group',
  'group.delete': 'Delete a group',
  'group.member.add': 'Add a group member',
  'group.member.change_role': "Change a group member's roles",
  'group.member.remove_roles': 'Take roles from a group member',
  'group.member.remove': 'Remove a group member',
  'invite.archive': 'Withdraw an invitation',
  'invite.archive_email': 'Withdraw the invitations to an address',
  'invite.create': 'Invite someone',
  'bank_lock.settings': 'Change the bank-lock settings',
  'approver.change': 'Approvers and veto list',
};

/** The held change in words. */
export const bankLockActionLabel = (id: string): string => ACTIONS[id] ?? id;

const STATES: Readonly<Record<BankLockState, string>> = {
  created: 'Waiting for signatures',
  signing: 'Waiting for the second signature',
  waiting: 'Signed, waiting to run',
  executing: 'Running',
  executed: 'Done',
  vetoed: 'Vetoed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  failed: 'Failed',
};

/** The request's status line. */
export const bankLockStateLabel = (state: BankLockState): string => STATES[state] ?? state;

const REASONS: Readonly<Record<string, string>> = {
  partial: 'It stopped part way: the change may be partly done.',
  interrupted: 'The server stopped while running it: the change may or may not have happened.',
  reclassified: 'It would now need other approvals, so it did not run.',
  requester_gone: 'The person who asked for it can no longer ask, so it did not run.',
  payload_mismatch: 'The stored change no longer matched its hash, so it did not run.',
  unknown_command: 'The server does not know this change, so it did not run.',
  notices_failed: 'Too few people could be told, so it did not run.',
  veto_unreachable: 'Too few people could still veto it, so it did not run.',
  approver_gone: 'Someone who approved it was blocked or removed, so it did not run.',
};

/** Why a finished request did not run, or an empty string when the server gave no reason it has words for. */
export const bankLockReasonLabel = (reason: string): string => REASONS[reason] ?? '';

/**
 * The Result row of a request that ran or failed: the made change, the reason in words, the server's own status
 * and error id, or, with none of them, that the reason is not known: a change that failed may be partly done.
 */
export const bankLockResultLabel = (state: BankLockState, result: BankLockResult): string => {
  if (state === 'executed') return bankLockRequestWords.executed;
  const reason = bankLockReasonLabel(result.reason);
  if (reason) return reason;
  if (result.status === 0) return 'The change failed for a reason this page does not know.';
  return `Refused (${result.status}${result.error ? `, ${result.error}` : ''})`;
};

const ACTORS: Readonly<Record<BankLockActor['kind'], string>> = {
  user: 'A user',
  admin_panel: 'The admin panel',
  management: 'A management key',
  emergency: 'The emergency login',
};

/** Who acted: a user's email, else their id; an operator surface in words. */
export const bankLockActorLabel = (actor: BankLockActor): string =>
  actor.kind === 'user' ? actor.email || actor.user_id || ACTORS.user : (ACTORS[actor.kind] ?? actor.kind);

const CANCELLED_AS: Readonly<Record<string, string>> = {
  requester: 'Withdrawn',
  approver: 'Rejected',
  emergency: 'Cancelled by the emergency login',
};

/** How a cancelled request ended, by the role the server says cancelled it. */
export const bankLockCancelledLabel = (as: BankLockCancel['as']): string => CANCELLED_AS[as] ?? 'Cancelled';

/** The Invitation row: who is invited and with which role. Empty for any other change, and when no email is given. */
export const bankLockInvitationLabel = ({ kind, payload }: Pick<BankLockRequest, 'kind' | 'payload'>): string => {
  if (kind !== 'invite.create') return '';
  const { email, role } = (payload.args ?? {}) as { email?: unknown; role?: unknown };
  if (!isText(email)) return '';
  return isText(role) ? `${email} as ${role}` : email;
};

/** The Signed by row: each signer's email, else their id. */
export const bankLockSignersLabel = (signatures: BankLockRequest['signatures']): string =>
  signatures.map((signature) => signature.email || signature.user_id).join(', ');

/** The Vetoes row. */
export const bankLockVetoCountLabel = (cast: number, threshold: number): string => `${cast} of ${threshold}`;

const WAIT_UNITS = [
  [86_400, 'day'],
  [3600, 'hour'],
  [60, 'minute'],
  [1, 'second'],
] as const;

/** The wait between the last signature and the run, in its two largest units: "1 day 2 hours". */
export const bankLockWaitLabel = (seconds: number): string => {
  if (seconds <= 0) return 'None';
  const parts: string[] = [];
  let rest = Math.floor(seconds);
  for (const [size, unit] of WAIT_UNITS) {
    const count = Math.floor(rest / size);
    rest -= count * size;
    if (count > 0 && parts.length < 2) parts.push(`${count} ${unit}${count === 1 ? '' : 's'}`);
  }
  return parts.join(' ');
};

/** A key's detail line, from an already formatted time. */
export const bankLockKeyLastUsedLabel = (time: string): string => `Last used ${time}`;
export const bankLockKeyAddedLabel = (time: string): string => `Added ${time}`;

/** The screen of an added key. */
export const bankLockKeyWasAddedMessage = (name: string): string => `${name} was added.`;

/** The question of a key's removal. */
export const bankLockRemoveKeyQuestion = (name: string): string => `Remove ${name}? It can no longer sign.`;

/** The user signs without a bank-lock key. */
export const BANK_LOCK_NO_KEY_ERROR_ID = 'error.banklock.no_key';

const ERRORS: Readonly<Record<string, string>> = {
  'error.banklock.not_approver': "You can't sign this request.",
  [BANK_LOCK_NO_KEY_ERROR_ID]: 'Add a bank-lock key first.',
  'error.banklock.cancel.not_allowed': "You can't do this on this request.",
  'error.banklock.veto.not_allowed': "You can't do this on this request.",
  'error.banklock.request.closed': 'This request is closed.',
  'error.banklock.already_signed': 'You already did this.',
  'error.banklock.veto.already': 'You already did this.',
  'error.banklock.request.expired': 'This request expired.',
  'error.banklock.signature.invalid': "The key's signature was refused. Try again.",
  'error.banklock.key.not_attested': 'This key model is not accepted.',
  'error.banklock.key.not_certified': 'This key model is not accepted.',
  'error.banklock.key.not_hardware': 'This key model is not accepted.',
  'error.banklock.key.uv_required': 'Set a PIN or fingerprint on the key first.',
  'error.banklock.key.limit': 'Key limit reached. Remove one first.',
  'error.banklock.key.exists': 'This key is already registered.',
  'error.banklock.key.not_found': 'This key is no longer in the list.',
  'error.banklock.key.invalid': "The key's answer was refused. Try again.",
};

export const bankLockKeyPromptClosedMessage = 'The key prompt closed. Try again.';
export const bankLockUnsupportedMessage = 'Security keys are not supported in this browser.';
/** Shown where the key is named, when a key add needs a stronger sign-in and no step-up can run in this app. */
export const bankLockKeyStepUpMessage = `This service can't confirm it's you. (${BANK_LOCK_KEY_STEP_UP_REQUIRED_ERROR_ID})`;

/** The one sentence a failed action shows. */
export const bankLockFailureMessage = (failure: BankLockFailure): string => {
  switch (failure.kind) {
    case 'not_configured':
      return bankLockNotConfiguredMessage;
    case 'ceremony':
      return bankLockKeyPromptClosedMessage;
    case 'unsupported':
      return bankLockUnsupportedMessage;
    case 'step_up':
    case 'step_up_elsewhere':
      return bankLockKeyStepUpMessage;
    case 'error':
      return (
        (failure.id !== null ? ERRORS[failure.id] : undefined) ?? serverFailureMessageFrom(failure) ?? twoFactorTryAgainMessage
      );
    default:
      return twoFactorTryAgainMessage;
  }
};

const REQUEST_NOT_FOUND_ERROR_ID = 'error.banklock.request.not_found';

/** What a failed read shows, and whether reading again can help. */
export type BankLockLoadFailureWords = { message: string; canRetry: boolean };

/** Reading again reads as the person who is signed in now. */
const personChangedWords: BankLockLoadFailureWords = { message: personChangedMessage, canRetry: true };

export const bankLockRequestLoadFailure = (failure: BankLockFailure): BankLockLoadFailureWords => {
  if (failure.kind === 'not_configured') return { message: bankLockNotConfiguredMessage, canRetry: false };
  if (failure.kind === 'error' && failure.id === REQUEST_NOT_FOUND_ERROR_ID)
    return { message: bankLockRequestWords.notFound, canRetry: false };
  if (failure.kind === 'person_changed') return personChangedWords;
  return { message: serverFailureMessageFrom(failure) ?? bankLockRequestWords.loadFailed, canRetry: true };
};

export const bankLockKeysLoadFailure = (failure: BankLockFailure): BankLockLoadFailureWords => {
  if (failure.kind === 'not_configured') return { message: bankLockNotConfiguredMessage, canRetry: false };
  if (failure.kind === 'person_changed') return personChangedWords;
  return { message: serverFailureMessageFrom(failure) ?? bankLockKeysWords.loadFailed, canRetry: true };
};
