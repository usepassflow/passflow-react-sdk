import type { FC } from 'react';
import { BankLockKeysView } from '@/components/ui';
import { useBankLockKeys } from '@/hooks/use-bank-lock-keys';
import { useUpgrade } from '@/hooks/use-upgrade';
import { bankLockKeysScreen } from './keys-screen';
import { bankLockKeysTitle, formatBankLockTime } from './labels';

/** The page takes no props. */
export type BankLockKeysPageProps = Record<string, never>;

/**
 * The signed-in user's bank-lock security keys: the list, adding one under an optional name, and removing one after a
 * confirmation. Render it inside `PassflowProvider`: adding a key asks for a second factor in the provider's step-up
 * prompt.
 */
export const BankLockKeysPage: FC<BankLockKeysPageProps> = () => {
  const { keys, phase, reload, add, askRemove, confirmRemove, back } = useBankLockKeys();
  const { status } = useUpgrade();
  // While the step-up prompt is open no key prompt is: the page only waits.
  const steppingUp = status === 'challenged' || status === 'submitting';

  return (
    <BankLockKeysView
      title={bankLockKeysTitle}
      state={bankLockKeysScreen({
        keys,
        phase: phase.kind === 'adding' && steppingUp ? { kind: 'loading' } : phase,
        formatTime: formatBankLockTime,
        onReload: reload,
        onAdd: (name) => void add(name),
        onAskRemove: askRemove,
        onConfirmRemove: () => void confirmRemove(),
        onBack: back,
      })}
    />
  );
};
