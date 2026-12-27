import type { BankLockRequest, BankLockState } from '@passflow/core';
import type { BankLockDetailRow, BankLockRequestViewState } from '@/components/ui';
import type { BankLockRequestPhase } from '@/hooks/use-bank-lock-request';
import {
  BANK_LOCK_NO_KEY_ERROR_ID,
  bankLockActionLabel,
  bankLockActorLabel,
  bankLockCancelledLabel,
  bankLockFailureMessage,
  bankLockInvitationLabel,
  bankLockLoadingMessage,
  bankLockRequestLoadFailure,
  bankLockRequestTitle,
  bankLockResultLabel,
  bankLockSignersLabel,
  bankLockStateLabel,
  bankLockTryAgainLabel,
  bankLockVetoCountLabel,
  bankLockWaitLabel,
  bankLockRequestWords as words,
} from './labels';

export type BankLockRequestScreenInput = {
  /** The request as the server sent it; null until it is read. */
  request: BankLockRequest | null;
  phase: BankLockRequestPhase;
  /** The signed-in user's id. The one who asked for the change withdraws it; an approver rejects it. */
  userId: string | undefined;
  /** True between pressing Sign and the sign start's answer. */
  signStarting: boolean;
  /** Where the user adds a bank-lock key; without it the refusal for a missing key has no link. */
  keysHref?: string;
  /** Formats one of the request's RFC 3339 times for reading. */
  formatTime: (time: string) => string;
  onReload: () => void;
  onSign: () => void;
  onUseKey: () => void;
  onAsk: (action: 'veto' | 'withdraw') => void;
  onConfirm: () => void;
  onBack: () => void;
};

type RowKey = 'expires' | 'wait' | 'runs' | 'signedBy' | 'vetoes' | 'result';

/** The rows a state adds under Tenant and Asked by, in the order they are drawn. */
const STATE_ROWS: Readonly<Record<BankLockState, readonly RowKey[]>> = {
  created: ['expires', 'wait'],
  signing: ['expires', 'wait', 'signedBy'],
  waiting: ['runs', 'signedBy', 'vetoes'],
  executing: ['signedBy'],
  executed: ['result'],
  vetoed: ['vetoes'],
  cancelled: ['result'],
  expired: [],
  failed: ['result'],
};

const resultValue = (request: BankLockRequest, formatTime: (time: string) => string): string => {
  if (request.state === 'executed') return words.executed;
  if (request.state === 'cancelled') {
    return request.cancelled ? `${bankLockCancelledLabel(request.cancelled.as)}, ${formatTime(request.cancelled.at)}` : '';
  }
  return request.result ? bankLockResultLabel(request.state, request.result) : '';
};

const rowValue = (key: RowKey, request: BankLockRequest, formatTime: (time: string) => string): string => {
  switch (key) {
    case 'expires':
      return request.expires_at ? formatTime(request.expires_at) : '';
    case 'wait':
      return bankLockWaitLabel(request.wait_seconds);
    case 'runs':
      return request.execute_at ? formatTime(request.execute_at) : '';
    case 'signedBy':
      return bankLockSignersLabel(request.signatures);
    case 'vetoes':
      return request.veto_user_ids.length > 0 ? bankLockVetoCountLabel(request.vetoes.length, request.veto_threshold) : '';
    case 'result':
      return resultValue(request, formatTime);
  }
};

const rowsOf = (request: BankLockRequest, formatTime: (time: string) => string): BankLockDetailRow[] =>
  [
    { label: words.rows.tenant, value: request.tenant_id },
    { label: words.rows.askedBy, value: bankLockActorLabel(request.requested_by) },
    { label: words.rows.invitation, value: bankLockInvitationLabel(request) },
    ...(STATE_ROWS[request.state] ?? []).map((key) => ({
      label: words.rows[key],
      value: rowValue(key, request, formatTime),
    })),
  ].filter((row) => row.value !== '');

const NOTES = { signed: words.signed, vetoed: words.vetoed, withdrawn: null } as const;

const isRequester = ({ requested_by: by }: BankLockRequest, userId: string | undefined): boolean =>
  by.kind === 'user' && userId !== undefined && by.user_id === userId;

/** The heading: the held change in words once the request is read. */
export const bankLockRequestScreenTitle = (request: BankLockRequest | null): string =>
  request ? bankLockActionLabel(request.action) : bankLockRequestTitle;

/**
 * What the request page draws for a phase. The three actions follow only what the server says the viewer may do; the
 * hashes and the approval address are passed on as the server sent them.
 */
export const bankLockRequestScreen = (input: BankLockRequestScreenInput): BankLockRequestViewState => {
  const { request, phase, formatTime } = input;

  if (phase.kind === 'load_failed') {
    const { message, canRetry } = bankLockRequestLoadFailure(phase.failure);
    return {
      kind: 'failed',
      message,
      retry: canRetry ? { label: bankLockTryAgainLabel, onClick: input.onReload } : undefined,
    };
  }
  if (phase.kind === 'loading' || request === null) return { kind: 'loading', message: bankLockLoadingMessage };

  const ownRequest = isRequester(request, input.userId);

  switch (phase.kind) {
    case 'ready': {
      const { viewer } = request;
      const needsKey = phase.failure?.kind === 'error' && phase.failure.id === BANK_LOCK_NO_KEY_ERROR_ID;
      return {
        kind: 'request',
        status: bankLockStateLabel(request.state),
        rows: rowsOf(request, formatTime),
        change: {
          label: words.changeLabel,
          text: `${request.payload.kind}\n${JSON.stringify(request.payload.args, null, 2)}`,
        },
        hash: { label: words.hashLabel, value: request.payload_hash },
        note: phase.done ? NOTES[phase.done] : null,
        error: phase.failure ? bankLockFailureMessage(phase.failure) : null,
        link: needsKey && input.keysHref ? { label: words.addKeyLabel, href: input.keysHref } : undefined,
        sign: viewer?.can_sign ? { label: words.signLabel, onClick: input.onSign, busy: input.signStarting } : undefined,
        veto: viewer?.can_veto ? { label: words.vetoLabel, onClick: () => input.onAsk('veto') } : undefined,
        withdraw: viewer?.can_cancel
          ? { label: ownRequest ? words.withdrawLabel : words.rejectLabel, onClick: () => input.onAsk('withdraw') }
          : undefined,
      };
    }
    case 'sign':
      return {
        kind: 'sign',
        ...words.sign,
        hash: { label: words.hashLabel, value: phase.start.payload_hash },
        busy: phase.busy,
        onConfirm: input.onUseKey,
        onCancel: input.onBack,
      };
    case 'confirm':
      return {
        kind: 'confirm',
        ...words[phase.action === 'withdraw' && !ownRequest ? 'reject' : phase.action],
        busy: phase.busy,
        onConfirm: input.onConfirm,
        onCancel: input.onBack,
      };
    case 'step_up':
    case 'origin': {
      const { message, linkLabel, backLabel } = phase.kind === 'step_up' ? words.stepUp : words.origin;
      return {
        kind: 'origin',
        message,
        link: { label: linkLabel, href: request.approval_url },
        backLabel,
        onBack: input.onBack,
      };
    }
  }
};
