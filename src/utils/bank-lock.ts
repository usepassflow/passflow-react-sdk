import {
  BANK_LOCK_NOT_CONFIGURED_ERROR_ID,
  BANK_LOCK_ORIGIN_NOT_ALLOWED_ERROR_ID,
  PassflowBankLockStepUpRequiredError,
} from '@passflow/core';
import type { UseUpgradeResult } from '@/hooks/use-upgrade';
import { serverErrorIdFrom, serverErrorStatusFrom } from './auth-error';
import { isUpgradeFailure, sessionChangeOf } from './upgrade-failure';
import { isStepUpUnavailableHere } from './upgrade-redirect';

/** Why a bank-lock call did not give its answer. */
export type BankLockFailure =
  /** The server runs no bank-lock service. */
  | { kind: 'not_configured' }
  /** This page's origin may not run the security-key ceremony. */
  | { kind: 'origin' }
  /** The server wants a stronger or fresher sign-in and the step-up prompt did not get one, or the user closed it. */
  | { kind: 'step_up' }
  /** The server wants a stronger or fresher sign-in and no step-up can run in this app: the Passflow page can. */
  | { kind: 'step_up_elsewhere' }
  /** On the hosted login page: the person signed in changed while the step-up ran, and the prompt closed without a word. */
  | { kind: 'person_changed' }
  /** The key prompt closed or returned nothing. */
  | { kind: 'ceremony' }
  /** This browser cannot use a security key. */
  | { kind: 'unsupported' }
  | { kind: 'error'; id: string | null; status: number | null };

/** What core's bank-lock service throws when the authenticator gives it nothing. */
const CEREMONY_MESSAGES: ReadonlySet<string> = new Set([
  'Security key signature was not completed',
  'Security key registration was not completed',
]);

/** What core's bank-lock service throws before the ceremony when the browser has no WebAuthn. */
const UNSUPPORTED_MESSAGE = 'Passkeys are not supported on this platform';

/** The browser rejects with a `NotAllowedError` when the user closes the key prompt or it times out. */
const isCeremonyFailure = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'NotAllowedError' || CEREMONY_MESSAGES.has(error.message));

/** The step-up prompt answered that no step-up can run in this app: none is installed, or its redirect did not start. */
class BankLockStepUpElsewhereError extends Error {
  constructor() {
    super('No step-up can run in this app');
    this.name = 'BankLockStepUpElsewhereError';
  }
}

/** `isHosted`: the page runs on the hosted session, where a session change during the step-up is told by the page. */
export const bankLockFailureFrom = (error: unknown, isHosted = false): BankLockFailure => {
  if (isHosted && sessionChangeOf(error)) return { kind: 'person_changed' };
  if (error instanceof BankLockStepUpElsewhereError || isStepUpUnavailableHere(error)) return { kind: 'step_up_elsewhere' };
  if (error instanceof PassflowBankLockStepUpRequiredError || isUpgradeFailure(error)) return { kind: 'step_up' };

  const id = serverErrorIdFrom(error);
  if (id === BANK_LOCK_NOT_CONFIGURED_ERROR_ID) return { kind: 'not_configured' };
  if (id === BANK_LOCK_ORIGIN_NOT_ALLOWED_ERROR_ID) return { kind: 'origin' };
  if (isCeremonyFailure(error)) return { kind: 'ceremony' };
  if (error instanceof Error && error.message === UNSUPPORTED_MESSAGE) return { kind: 'unsupported' };

  const status = serverErrorStatusFrom(error);
  return {
    kind: 'error',
    id: typeof id === 'string' ? id : null,
    status: typeof status === 'number' ? status : null,
  };
};

/**
 * Runs `call`. When it rejects with `PassflowBankLockStepUpRequiredError`, asks the step-up prompt for the error's own
 * challenge and runs `call` once more.
 *
 * Rejects with the step-up error itself when the prompt was closed or did not succeed; with what `elevate` rejects with,
 * the hosted session's change of person; with an error that
 * `bankLockFailureFrom` reads as `step_up_elsewhere` when no step-up can run in this app; and with whatever the second
 * run rejects with.
 */
export const withBankLockStepUp = async <T>(call: () => Promise<T>, elevate: UseUpgradeResult['elevate']): Promise<T> => {
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof PassflowBankLockStepUpRequiredError)) throw error;
    const settled = await elevate({ acrValues: error.challenge.acrValues, maxAge: error.challenge.maxAge });
    if (settled?.status === 'idle' || (settled?.status === 'error' && settled.kind === 'unavailable')) {
      throw new BankLockStepUpElsewhereError();
    }
    if (settled?.status !== 'success') throw error;
  }
  return call();
};
