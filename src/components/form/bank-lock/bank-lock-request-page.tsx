import type { FC } from 'react';
import { BankLockRequestView } from '@/components/ui';
import { withHydration } from '@/hocs/with-hydration';
import { useBankLockRequest } from '@/hooks/use-bank-lock-request';
import { useUser } from '@/hooks/use-user';
import { PageFrame, useSettingsSettled } from '../page-frame';
import { bankLockLoadingMessage, bankLockRequestTitle, formatBankLockTime } from './labels';
import { bankLockRequestScreen, bankLockRequestScreenTitle } from './request-screen';

export type BankLockRequestPageProps = {
  /** The tenant the held change belongs to. */
  tenantId: string;
  /** The held change to show. */
  requestId: string;
  /** Where the user adds a bank-lock key. With it, a user who signs without a key gets a link there. */
  keysHref?: string;
};

const BankLockRequest: FC<BankLockRequestPageProps> = ({ tenantId, requestId, keysHref }) => {
  const { id: userId } = useUser();
  const { request, phase, signStarting, reload, startSign, finishSign, ask, confirm, back } = useBankLockRequest(
    tenantId,
    requestId,
  );

  const title = bankLockRequestScreenTitle(request);

  return (
    <PageFrame title={title}>
      <BankLockRequestView
        framed
        title={title}
        state={bankLockRequestScreen({
          request,
          phase,
          userId,
          signStarting,
          keysHref,
          formatTime: formatBankLockTime,
          onReload: reload,
          onSign: () => void startSign(),
          onUseKey: () => void finishSign(),
          onAsk: ask,
          onConfirm: () => void confirm(),
          onBack: back,
        })}
      />
    </PageFrame>
  );
};

const BankLockRequestPageScreen: FC<BankLockRequestPageProps> = (props) =>
  useSettingsSettled() ? (
    // A page for each request: an answer that arrives late for one never shows on another.
    <BankLockRequest key={`${props.tenantId}/${props.requestId}`} {...props} />
  ) : (
    <PageFrame title={bankLockRequestTitle}>
      <BankLockRequestView framed title={bankLockRequestTitle} state={{ kind: 'loading', message: bankLockLoadingMessage }} />
    </PageFrame>
  );

/**
 * One held change of a tenant for the signed-in user: what it does, the hash a security key signs, and the actions the
 * server says this user may take: sign, veto, withdraw or reject. Render it inside `PassflowProvider`: a veto that needs a
 * second factor asks for it in the provider's step-up prompt.
 *
 * It draws the whole page. To show the change inside a page of your own, use `BankLockRequestView` with
 * `useBankLockRequest` and `bankLockRequestScreen`.
 */
export const BankLockRequestPage = withHydration(BankLockRequestPageScreen);
