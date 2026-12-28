import type { BankLockKey } from '@passflow/core';
import type { BankLockKeysViewState } from '@/components/ui';
import type { BankLockKeysPhase } from '@/hooks/use-bank-lock-keys';
import {
  bankLockFailureMessage,
  bankLockKeyAddedLabel,
  bankLockKeyLastUsedLabel,
  bankLockKeysLoadFailure,
  bankLockKeyWasAddedMessage,
  bankLockLoadingMessage,
  bankLockRemoveKeyQuestion,
  bankLockTouchKeyMessage,
  bankLockTryAgainLabel,
  bankLockKeysWords as words,
} from './labels';

export type BankLockKeysScreenInput = {
  /** The user's keys as the server sent them. */
  keys: readonly BankLockKey[];
  /** While the step-up dialog is open during `adding`, pass `{ kind: 'loading' }`: no key is asked for yet. */
  phase: BankLockKeysPhase;
  /** Where the held change is; without it the view has no link back. */
  backHref?: string;
  /** Formats one of a key's RFC 3339 times for reading. */
  formatTime: (time: string) => string;
  onReload: () => void;
  onAskAdd: () => void;
  /** Receives the name field's text as typed. */
  onAdd: (name: string) => void;
  onAskRemove: (keyId: string) => void;
  onConfirmRemove: () => void;
  onBack: () => void;
};

const keyDetail = (key: BankLockKey, formatTime: (time: string) => string): string => {
  if (!key.usable) return words.unusable;
  return key.last_used_at
    ? bankLockKeyLastUsedLabel(formatTime(key.last_used_at))
    : bankLockKeyAddedLabel(formatTime(key.created_at));
};

/** What the keys page draws for a phase. */
export const bankLockKeysScreen = (input: BankLockKeysScreenInput): BankLockKeysViewState => {
  const { keys, phase, formatTime } = input;
  const link = input.backHref ? { label: words.backToRequest, href: input.backHref } : undefined;

  switch (phase.kind) {
    case 'loading':
      return { kind: 'loading', message: bankLockLoadingMessage };
    case 'load_failed': {
      const { message, canRetry } = bankLockKeysLoadFailure(phase.failure);
      return {
        kind: 'failed',
        message,
        retry: canRetry ? { label: bankLockTryAgainLabel, onClick: input.onReload } : undefined,
        link,
      };
    }
    case 'ready':
      return {
        kind: 'keys',
        label: words.listLabel,
        emptyMessage: words.empty,
        keys: keys.map((key) => ({ id: key.id, name: key.name, detail: keyDetail(key, formatTime) })),
        removeLabel: words.removeLabel,
        addLabel: words.addLabel,
        link,
        onAdd: input.onAskAdd,
        onRemove: input.onAskRemove,
      };
    case 'naming':
      return {
        kind: 'name',
        nameLabel: words.nameLabel,
        name: phase.name,
        continueLabel: words.continueLabel,
        cancelLabel: words.cancelLabel,
        error: phase.failure ? bankLockFailureMessage(phase.failure) : null,
        onContinue: input.onAdd,
        onCancel: input.onBack,
      };
    case 'adding':
      return { kind: 'loading', message: bankLockTouchKeyMessage };
    case 'added':
      return {
        kind: 'added',
        message: bankLockKeyWasAddedMessage(phase.name),
        doneLabel: words.doneLabel,
        link,
        onDone: input.onBack,
      };
    case 'confirm_remove':
      return {
        kind: 'confirm',
        message: bankLockRemoveKeyQuestion(keys.find((key) => key.id === phase.keyId)?.name ?? ''),
        ...words.remove,
        error: phase.failure ? bankLockFailureMessage(phase.failure) : null,
        busy: phase.busy,
        onConfirm: input.onConfirmRemove,
        onCancel: input.onBack,
      };
    case 'origin':
      return { kind: 'origin', ...words.origin, onBack: input.onBack };
  }
};
