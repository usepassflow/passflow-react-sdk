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
 *
 * A Passflow server that does not know `purpose=upgrade` answers every method without `reaches_acr_max`. Its answer
 * cannot tell which factors reach the level, so the offered factors are kept as they are.
 */
export const heldUpgradeFactors = (
  offered: readonly UpgradeFactor[],
  methods: readonly RegisteredTwoFactorMethod[],
  challenge: Pick<UpgradeChallenge, 'requiredLevel' | 'acrValues'>,
): readonly UpgradeFactor[] => {
  if (methods.length > 0 && !methods.some((method) => method.reaches_acr_max !== undefined)) return offered;
  const level = challenge.requiredLevel ?? requiredAcrLevel(challenge.acrValues);
  const reaches = (method: RegisteredTwoFactorMethod): boolean =>
    level === undefined || Number(method.reaches_acr_max || Number.NaN) >= level;
  return offered.filter((factor) => methods.some((method) => method.method === factor.type && reaches(method)));
};

/** A Passflow server without the methods route answers 404; the step-up then offers its factors as before. */
export const isMethodsReadUnsupported = (error: unknown): boolean => {
  const failure = error as { status?: unknown; response?: { status?: unknown } } | null;
  return failure?.status === 404 || failure?.response?.status === 404;
};
