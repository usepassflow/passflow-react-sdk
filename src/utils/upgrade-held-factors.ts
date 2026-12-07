import { type RegisteredTwoFactorMethod, requiredAcrLevel, type UpgradeChallenge, type UpgradeFactor } from '@passflow/core';
import { UPGRADE_FACTORS_UNAVAILABLE_DETAIL } from '@/components/ui/upgrade-dialog/state-mapping';

/** The user's verification methods could not be read, so the step-up has nothing it can offer. */
export class UpgradeFactorsUnavailableError extends Error {
  readonly cause?: unknown;

  constructor(cause?: unknown) {
    super(UPGRADE_FACTORS_UNAVAILABLE_DETAIL);
    this.name = 'UpgradeFactorsUnavailableError';
    this.cause = cause;
  }
}

/**
 * The offered factors the user holds and that reach the challenge's level, in the order offered.
 *
 * `methods` is the Passflow server's answer to `GET /v2/user/2fa/methods?purpose=upgrade`. A method reaches the level
 * when its `reaches_acr_max` is at least the level; `''` reaches none. With no level asked for (a challenge that only
 * asks for a recent sign-in) every held factor is kept. Methods with no offered factor, such as push, drop out, and
 * several passkeys count as the one passkey factor.
 */
export const heldUpgradeFactors = (
  offered: readonly UpgradeFactor[],
  methods: readonly RegisteredTwoFactorMethod[],
  challenge: Pick<UpgradeChallenge, 'requiredLevel' | 'acrValues'>,
): readonly UpgradeFactor[] => {
  const level = challenge.requiredLevel ?? requiredAcrLevel(challenge.acrValues);
  const reaches = (method: RegisteredTwoFactorMethod): boolean =>
    level === undefined || Number(method.reaches_acr_max || Number.NaN) >= level;
  return offered.filter((factor) => methods.some((method) => method.method === factor.type && reaches(method)));
};
