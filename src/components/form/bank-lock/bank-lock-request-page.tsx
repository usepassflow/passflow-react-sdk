import type { FC } from 'react';
import { BankLockRequestView } from '@/components/ui';
import { useBankLockRequest } from '@/hooks/use-bank-lock-request';
import { useUser } from '@/hooks/use-user';
import { formatBankLockTime } from './labels';
import { bankLockRequestScreen, bankLockRequestScreenTitle } from './request-screen';

export type BankLockRequestPageProps = {
  /** The tenant the held change belongs to. */
  tenantId: string;
  /** The held change to show. */
  requestId: string;
};

/**
 * One held change of a tenant for the signed-in user: what it does, the hash a security key signs, and the actions the
 * server says this user may take: sign, veto, withdraw or reject. Render it inside `PassflowProvider`: a veto that needs a
 * second factor asks for it in the provider's step-up prompt.
 */
export const BankLockRequestPage: FC<BankLockRequestPageProps> = ({ tenantId, requestId }) => {
  const { id: userId } = useUser();
  const { request, phase, signStarting, reload, startSign, finishSign, ask, confirm, back } = useBankLockRequest(
    tenantId,
    requestId,
  );

  return (
    <BankLockRequestView
      title={bankLockRequestScreenTitle(request)}
      state={bankLockRequestScreen({
        request,
        phase,
        userId,
        signStarting,
        formatTime: formatBankLockTime,
        onReload: reload,
        onSign: () => void startSign(),
        onUseKey: () => void finishSign(),
        onAsk: ask,
        onConfirm: () => void confirm(),
        onBack: back,
      })}
    />
  );
};
