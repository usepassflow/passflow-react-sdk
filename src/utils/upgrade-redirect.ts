import { type Passflow, TokenDeliveryMode, type UpgradeChallenge } from '@passflow/core';
import { dialogOutcomeFromError, UPGRADE_REDIRECT_FAILED_DETAIL } from '@/components/ui/upgrade-dialog/state-mapping';
import { setupErrorMessageFrom } from './auth-error';
import { startHostedSignIn } from './hosted-sign-in';
import { isUpgradeFailure } from './upgrade-failure';

/** A token-exchange step-up whose redirect to the hosted sign-in did not start. `cause` is what the redirect rejected with. */
export class UpgradeRedirectFailedError extends Error {
  readonly cause?: unknown;

  constructor(cause?: unknown) {
    super(setupErrorMessageFrom(cause) ?? UPGRADE_REDIRECT_FAILED_DETAIL);
    this.name = 'UpgradeRedirectFailedError';
    this.cause = cause;
  }
}

/** Token-exchange (BFF) mode: the page holds no tokens, so a step-up is a hosted sign-in. */
export const stepsUpByRedirect = (passflow: Passflow): boolean => passflow.getDeliveryMode() === TokenDeliveryMode.BFF;

/**
 * The hosted step-up: a hosted sign-in that asks for the challenge's level and age. It lands where the app's hosted
 * sign-in lands, or on `redirectUrl` when one is given.
 */
export const startStepUpRedirect = (
  passflow: Passflow,
  challenge: Pick<UpgradeChallenge, 'acrValues' | 'maxAge'>,
  redirectUrl?: string,
): Promise<void> => startHostedSignIn(passflow, { acrValues: challenge.acrValues, maxAge: challenge.maxAge, redirectUrl });

/** A step-up that ended because none could run in this app: none is installed, or its redirect did not start. */
export const isStepUpUnavailableHere = (error: unknown): boolean =>
  isUpgradeFailure(error) && dialogOutcomeFromError(error) === 'unavailable';
