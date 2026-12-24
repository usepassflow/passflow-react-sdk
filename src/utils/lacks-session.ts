import { type Passflow, TokenDeliveryMode } from '@passflow/core';
import { readEmailVerificationStep } from './email-verification';

/** The server set no cookie and named no step: no session exists. A named step is the caller's to route. */
export const lacksSession = (passflow: Pick<Passflow, 'hostedSession' | 'getDeliveryMode'>, answer: unknown): boolean => {
  const { token_delivery, cookies, tfa_token } = (answer ?? {}) as {
    token_delivery?: unknown;
    cookies?: unknown;
    tfa_token?: unknown;
  };
  if (token_delivery !== 'cookie' || !Array.isArray(cookies) || cookies.length > 0) return false;
  if (tfa_token || readEmailVerificationStep(answer) !== null) return false;
  return !passflow.hostedSession && passflow.getDeliveryMode() !== TokenDeliveryMode.BFF;
};
