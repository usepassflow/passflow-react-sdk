import {
  isUpgradeTransportError,
  UpgradeCancelledError,
  UpgradeInsufficientError,
  UpgradeSessionChangedError,
  UpgradeSignInRequiredError,
  UpgradeUnavailableError,
  UpgradeUnsatisfiableError,
} from '@passflow/core';

/** The session change that ended a step-up: the failure itself, or what its prompt was rejected with. */
export const sessionChangeOf = (error: unknown): UpgradeSessionChangedError | undefined =>
  [error, (error as { cause?: unknown } | null)?.cause].find((e) => e instanceof UpgradeSessionChangedError);

/**
 * A step-up that core ran for a call and that ended without the call's answer: closed by the user, or failed. Its dialog
 * said all there is to say, so the form behind it shows no error.
 */
export const isUpgradeFailure = (error: unknown): boolean =>
  error instanceof UpgradeCancelledError ||
  error instanceof UpgradeInsufficientError ||
  error instanceof UpgradeUnsatisfiableError ||
  error instanceof UpgradeSignInRequiredError ||
  error instanceof UpgradeUnavailableError ||
  error instanceof UpgradeSessionChangedError ||
  isUpgradeTransportError(error);
