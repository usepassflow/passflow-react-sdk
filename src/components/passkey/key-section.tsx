import type { PassflowUserPasskey } from '@passflow/core';
import { type FC, useEffect, useState } from 'react';
import { KeyList, type KeyListRename, type KeyListRow } from '@/components/ui';
import { FORMATS } from '@/constants';
import { type UserKeyAction, useUserWebAuthnKeys, type WebAuthnKeyKind } from '@/hooks/use-user-passkeys';
import { formatDateToString, usedFieldString } from '@/utils';

const errorCopy: Record<UserKeyAction, string> = {
  list: 'Could not load your keys. Try again later.',
  add: 'Could not add the key.',
  rename: 'Could not rename the key.',
  remove: 'Could not remove the key.',
};

const copy = {
  passkey: {
    heading: 'Passkeys',
    add: 'Create a Passkey',
    empty: 'No passkeys yet.',
    fallbackName: 'Passkey',
    renameTitle: 'Rename passkey',
    icon: 'passkey',
  },
  'security-key': {
    heading: 'Security keys',
    add: 'Add a Security Key',
    empty: 'No security keys yet.',
    fallbackName: 'Security key',
    renameTitle: 'Rename security key',
    icon: 'key',
  },
} as const;

const toRow = (key: PassflowUserPasskey, fallbackName: string): KeyListRow => {
  const lastUsed = usedFieldString(key.last_auth_at, 'last_used');
  return {
    id: key.id,
    name: key.name || fallbackName,
    created: `Created ${formatDateToString(key.enrolled_at, FORMATS.fullMonthDayYear)}`,
    lastUsed: lastUsed === 'default' ? `Last used ${formatDateToString(key.last_auth_at, FORMATS.fullMonthDayYear)}` : lastUsed,
  };
};

type KeySectionProps = {
  kind: WebAuthnKeyKind;
  relyingPartyId?: string;
  /** Shows the section's heading. Off when the page title already names the only list. */
  withHeading: boolean;
  /** The list was read, and again after every change. */
  onListed?: (hasKeys: boolean) => void;
  /** The person had no key of this kind and added one. */
  onFirstAdded?: () => void;
};

/** One kind of key: reads and changes it through the shared hook and maps the result to `KeyList`. */
export const KeySection: FC<KeySectionProps> = ({ kind, relyingPartyId, withHeading, onListed, onFirstAdded }) => {
  const text = copy[kind];
  const { data, createUserPasskey, editUserPasskey, deleteUserPasskey, isLoading, isBusy, failedAction, isUnavailable } =
    useUserWebAuthnKeys(kind, onFirstAdded);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const rows = data.map((key) => toRow(key, text.fallbackName));
  const hasKeys = data.length > 0;
  useEffect(() => {
    if (!isLoading) onListed?.(hasKeys);
  }, [isLoading, hasKeys, onListed]);
  const renaming = rows.find((row) => row.id === renamingId);

  // A server older than security keys has no list to read: show nothing rather than an error.
  if (kind === 'security-key' && isUnavailable) return null;

  const rename: KeyListRename | null = renaming
    ? {
        id: renaming.id,
        title: text.renameTitle,
        label: 'Name',
        initialName: renaming.name,
        saveLabel: 'Save',
        cancelLabel: 'Cancel',
        onSave: (name) => {
          setRenamingId(null);
          void editUserPasskey(name, renaming.id);
        },
        onCancel: () => setRenamingId(null),
      }
    : null;

  return (
    <KeyList
      heading={withHeading ? text.heading : undefined}
      label={text.heading}
      icon={text.icon}
      keys={rows}
      emptyMessage={text.empty}
      addLabel={text.add}
      labels={{ actions: 'Actions for', rename: 'Rename', remove: 'Remove' }}
      loading={isLoading}
      busy={isBusy}
      error={failedAction ? errorCopy[failedAction] : null}
      rename={rename}
      onAdd={() => void createUserPasskey(relyingPartyId)}
      onRename={setRenamingId}
      onRemove={(id) => void deleteUserPasskey(id)}
      testId={`key-list-${kind}`}
    />
  );
};
