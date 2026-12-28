import type { FC } from 'react';
import { BankLockKeysView } from '@/components/ui';
import { withHydration } from '@/hocs/with-hydration';
import { useBankLockKeys } from '@/hooks/use-bank-lock-keys';
import { useUpgrade } from '@/hooks/use-upgrade';
import { PageFrame, useSettingsSettled } from '../page-frame';
import { bankLockKeysScreen } from './keys-screen';
import { bankLockKeysTitle, bankLockLoadingMessage, formatBankLockTime } from './labels';

export type BankLockKeysPageProps = {
  /** Where the held change is. With it the page shows a "Back to the request" link. */
  backHref?: string;
};

const BankLockKeys: FC<BankLockKeysPageProps> = ({ backHref }) => {
  const { keys, phase, reload, askAdd, add, askRemove, confirmRemove, back } = useBankLockKeys();
  const { status } = useUpgrade();
  // While the step-up prompt is open no key prompt is: the page only waits.
  const steppingUp = status === 'challenged' || status === 'submitting';

  return (
    <PageFrame title={bankLockKeysTitle}>
      <BankLockKeysView
        framed
        title={bankLockKeysTitle}
        state={bankLockKeysScreen({
          keys,
          phase: phase.kind === 'adding' && steppingUp ? { kind: 'loading' } : phase,
          backHref,
          formatTime: formatBankLockTime,
          onReload: reload,
          onAskAdd: askAdd,
          onAdd: (name) => void add(name),
          onAskRemove: askRemove,
          onConfirmRemove: () => void confirmRemove(),
          onBack: back,
        })}
      />
    </PageFrame>
  );
};

const BankLockKeysPageScreen: FC<BankLockKeysPageProps> = (props) =>
  useSettingsSettled() ? (
    <BankLockKeys {...props} />
  ) : (
    <PageFrame title={bankLockKeysTitle}>
      <BankLockKeysView framed title={bankLockKeysTitle} state={{ kind: 'loading', message: bankLockLoadingMessage }} />
    </PageFrame>
  );

/**
 * The signed-in user's bank-lock security keys: the list, adding one under an optional name, and removing one after a
 * confirmation. Render it inside `PassflowProvider`: adding a key asks for a second factor in the provider's step-up
 * prompt.
 *
 * It draws the whole page. To show the keys inside a page of your own, use `BankLockKeysView` with `useBankLockKeys` and
 * `bankLockKeysScreen`.
 */
export const BankLockKeysPage = withHydration(BankLockKeysPageScreen);
