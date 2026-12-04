import type { Passflow, TwoFactorChallengeResponse } from '@passflow/core';
import { serverErrorIdFrom, serverErrorStatusFrom } from '@/utils/auth-error';
import { classifyTwoFactorError } from '@/utils/classify-two-factor-error';
import { getPushStatusReader } from './core-bridge';

const DENIED_ID = 'error.2fa.push.denied';
const EXPIRED_ID = 'error.2fa.push.expired';
const PENDING_ID = 'error.2fa.push.pending';
const NOT_CONFIGURED_ID = 'error.2fa.push.not_configured';

export type PushStatusResult =
  | { kind: 'pending'; expiresInSeconds?: number }
  | { kind: 'approved' }
  /** The other browser refused the sign-in. */
  | { kind: 'denied' }
  /** The request ran out of time, or a newer one replaced it. */
  | { kind: 'expired' }
  /** This core cannot read the status, or the server has push sign-in turned off. */
  | { kind: 'unavailable' }
  /** Anything else, such as a network failure: read again at the next tick. */
  | { kind: 'transient' };

const positiveSeconds = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;

/** Reads whether the other browser has answered the push request of the pending sign-in. Never rejects. */
export const pushStatus = async (passflow: Passflow, challengeId: string): Promise<PushStatusResult> => {
  const read = getPushStatusReader(passflow);
  if (!read) return { kind: 'unavailable' };
  try {
    const answer = await read(challengeId);
    if (answer.status === 'approved') return { kind: 'approved' };
    if (answer.status === 'pending') {
      const expiresInSeconds = positiveSeconds(answer.expires_in_seconds);
      return expiresInSeconds === undefined ? { kind: 'pending' } : { kind: 'pending', expiresInSeconds };
    }
    return { kind: 'transient' };
  } catch (error) {
    const id = serverErrorIdFrom(error);
    if (id === DENIED_ID) return { kind: 'denied' };
    if (id === EXPIRED_ID) return { kind: 'expired' };
    if (id === NOT_CONFIGURED_ID || serverErrorStatusFrom(error) === 501) return { kind: 'unavailable' };
    return { kind: 'transient' };
  }
};

export type PushVerifyResult =
  | { kind: 'signed-in' }
  /** The approval is not claimable yet: go back to waiting. */
  | { kind: 'pending' }
  | { kind: 'denied' }
  | { kind: 'expired' }
  /** The sign-in itself ended: only a new sign-in goes on. */
  | { kind: 'sign-in-over' }
  | { kind: 'rate-limited' }
  | { kind: 'failed' };

/** Claims the approved push request and finishes the sign-in, as core does for any second factor. Never rejects. */
export const verifyPushChallenge = async (passflow: Passflow, challengeId: string): Promise<PushVerifyResult> => {
  try {
    await passflow.twoFactor.verifyV2({ challenge_id: challengeId, method: 'push_webpush', response: '' });
    return { kind: 'signed-in' };
  } catch (error) {
    const id = serverErrorIdFrom(error);
    if (id === PENDING_ID) return { kind: 'pending' };
    if (id === DENIED_ID) return { kind: 'denied' };
    if (id === EXPIRED_ID) return { kind: 'expired' };
    const { type } = classifyTwoFactorError(error);
    if (type === 'rate_limited') return { kind: 'rate-limited' };
    if (type === 'expired') return { kind: 'sign-in-over' };
    return { kind: 'failed' };
  }
};

/** What a push challenge shows: the number to type on the other browser, and how long the request lives. */
export type PushChallengeFields = { number: string; expiresInSeconds: number };

/** The push fields of a challenge answer, or null when either is missing or malformed. */
export const pushChallengeFields = (challenge: TwoFactorChallengeResponse): PushChallengeFields | null => {
  const fields = challenge as TwoFactorChallengeResponse & { number_match?: unknown; expires_in_seconds?: unknown };
  const number = fields.number_match;
  const expiresInSeconds = positiveSeconds(fields.expires_in_seconds);
  if (typeof number !== 'string' || !/^\d{6}$/.test(number) || expiresInSeconds === undefined) return null;
  return { number, expiresInSeconds };
};
