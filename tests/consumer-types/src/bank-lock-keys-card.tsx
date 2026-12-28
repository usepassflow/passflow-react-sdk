import {
  BankLockKeysView,
  bankLockKeysScreen,
  bankLockKeysTitle,
  formatBankLockTime,
  useAuth,
  useBankLockKeys,
  useUpgrade,
} from '@passflow/react';

const KeysCard = ({ backHref }: { backHref?: string }) => {
  const { keys, phase, reload, askAdd, add, askRemove, confirmRemove, back } = useBankLockKeys();
  const { status } = useUpgrade();
  // While the step-up dialog is open the browser asks for no key, so the card shows "Loading…".
  const steppingUp = status === 'challenged' || status === 'submitting';

  return (
    <BankLockKeysView
      title={bankLockKeysTitle}
      state={bankLockKeysScreen({
        keys,
        phase: phase.kind === 'adding' && steppingUp ? { kind: 'loading' } : phase,
        backHref, // optional: the address of the held change
        formatTime: formatBankLockTime,
        onReload: reload,
        onAskAdd: askAdd,
        onAdd: (name) => void add(name),
        onAskRemove: askRemove,
        onConfirmRemove: () => void confirmRemove(),
        onBack: back,
      })}
    />
  );
};

// Inside your own page
export const SecurityKeysCard = ({ backHref }: { backHref?: string }) =>
  useAuth().isSignedIn ? <KeysCard backHref={backHref} /> : null;
