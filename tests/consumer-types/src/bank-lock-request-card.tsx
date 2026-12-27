import {
  BankLockRequestView,
  bankLockRequestScreen,
  bankLockRequestScreenTitle,
  formatBankLockTime,
  useAuth,
  useBankLockRequest,
  useUser,
} from '@passflow/react';

type LockedChangeProps = { tenantId: string; requestId: string };

const RequestCard = ({ tenantId, requestId }: LockedChangeProps) => {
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
        keysHref: '/security-keys', // optional: the address of your keys page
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

// Inside your own page. The key gives each change its own card: an answer that arrives late for one never shows on another.
export const LockedChangeCard = (props: LockedChangeProps) =>
  useAuth().isSignedIn ? <RequestCard key={`${props.tenantId}/${props.requestId}`} {...props} /> : null;
