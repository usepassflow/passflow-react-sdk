import {
  isUpgradeTransportError,
  UpgradeCancelledError,
  UpgradeInsufficientError,
  UpgradeSessionChangedError,
  UpgradeSignInRequiredError,
  UpgradeUnavailableError,
  UpgradeUnsatisfiableError,
} from '@passflow/core';

/** A step-up that core ran for a call and that ended without the call's answer: closed by the user, or failed. */
export const isUpgradeFailure = (error: unknown): boolean =>
  error instanceof UpgradeCancelledError ||
  error instanceof UpgradeInsufficientError ||
  error instanceof UpgradeUnsatisfiableError ||
  error instanceof UpgradeSignInRequiredError ||
  error instanceof UpgradeUnavailableError ||
  error instanceof UpgradeSessionChangedError ||
  isUpgradeTransportError(error);
