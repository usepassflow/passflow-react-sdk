import { PassflowBankLockStepUpRequiredError, PassflowError } from '@passflow/core';
import type { UseUpgradeResult } from '@/hooks/use-upgrade';

const errorBody = (id: string, status: number) => ({ id, status, location: '', message: 'Test refusal', time: '' });
export const refusal = (id: string, status: number) => new PassflowError(errorBody(id, status));

export const challengeError = (
  id: string,
  status: 401 | 403,
  options: { acrValues?: string; requiredLevel?: number; maxAge?: number } = {},
) =>
  new PassflowBankLockStepUpRequiredError(errorBody(id, status), {
    status,
    acrValues: '2',
    requiredLevel: 2,
    ...options,
  } as ConstructorParameters<typeof PassflowBankLockStepUpRequiredError>[1]);

// The boundary doubles supply only the settled-state discriminant the retry contract requires.
export const elevated = (status: 'success' | 'error') =>
  ({ status }) as NonNullable<Awaited<ReturnType<UseUpgradeResult['elevate']>>>;
