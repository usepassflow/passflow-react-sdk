import { type FC, useEffect, useRef, useState } from 'react';
import { type UserRecoveryActionView, UserRecoveryView, type UserRecoveryViewState } from '@/components/ui';
import { type UserRecoveryAction, type UserRecoveryPhase, useUserRecovery } from '@/hooks/use-user-recovery';
import { twoFactorTryAgainMessage } from '@/utils/auth-error';
import {
  USER_RECOVERY_AUDIT_LOG_MISSING_ERROR_ID,
  USER_RECOVERY_RATE_LIMITED_ERROR_ID,
  type UserRecoveryClient,
  UserRecoveryError,
} from '@/utils/user-recovery-client';

export type UserRecoveryProps = {
  /** The user whose second factor the administrator helps recover. */
  userId: string;
  /** Calls the server with the administrator's token; see `createUserRecoveryClient`. */
  client: UserRecoveryClient;
  /** The app the reset link is sent through; it must enable the authenticator app. Without it the reset link action is not offered. */
  appId?: string;
  /** The heading. Defaults to 'Two-factor recovery'. */
  title?: string;
  /**
   * Called when the server asks the administrator for a recent sign-in with a
   * second factor before a recovery action. Resolve `true` once the session is
   * strong enough and the action is retried once; resolve `false` to show the
   * "verify it is you" notice. Without it, the step-up prompt of an enclosing
   * `UpgradeProvider` is used (level 2); without either, the notice is shown.
   */
  onStepUpRequired?: () => Promise<boolean>;
  /** Called after an action succeeded on the server. */
  onComplete?: (action: UserRecoveryAction) => void;
};

const COPY: Record<UserRecoveryAction, { label: string; description: string; confirm: string; confirmLabel: string }> = {
  reset_link: {
    label: 'Send a reset link',
    description: 'Emails a link that lets the user set up a new authenticator app. It works for 24 hours.',
    confirm: 'Send the user a link to replace their authenticator app? Their trusted devices are forgotten.',
    confirmLabel: 'Send link',
  },
  clear: {
    label: 'Clear and re-enrol',
    description:
      'Removes the authenticator app and recovery codes. The user sets up a new factor at their next sign-in. Passkeys stay.',
    confirm: "Remove this user's authenticator app and recovery codes? Their trusted devices are forgotten.",
    confirmLabel: 'Clear',
  },
  bypass_code: {
    label: 'Issue a one-time code',
    description: 'A code the user types instead of their second factor, once, within 15 minutes.',
    confirm: 'Issue a one-time bypass code? Give it to the user only after you have checked who they are.',
    confirmLabel: 'Issue code',
  },
};

const formatDateTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};

const formatTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(date);
};

const failureMessage = (error: unknown): string => {
  if (!(error instanceof UserRecoveryError)) return twoFactorTryAgainMessage;
  if (error.status === 429 || error.id === USER_RECOVERY_RATE_LIMITED_ERROR_ID) {
    if (error.retryAfter === undefined) return 'Too many recovery actions. Try again later.';
    const minutes = Math.max(1, Math.ceil(error.retryAfter / 60));
    return `Too many recovery actions. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
  }
  if (error.status === 501 || error.id === USER_RECOVERY_AUDIT_LOG_MISSING_ERROR_ID) {
    return 'Two-factor recovery is turned off on this server.';
  }
  if (error.status === 404) return 'This user no longer exists.';
  if (error.status === 400) return error.message.trim() || 'This app cannot send a reset link.';
  return twoFactorTryAgainMessage;
};

/** Resolves `true` only once the text is on the clipboard; a denied or missing clipboard is `false`. */
const copyToClipboard = async (text: string): Promise<boolean> => {
  if (!navigator.clipboard) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

/**
 * Lets an administrator help a user who lost their second factor: send a reset
 * link, clear the second factors, or issue a one-time bypass code.
 *
 * **Admin consoles only.** Mount it only in an operator's own admin console,
 * behind the operator's admin sign-in, with a client that carries an admin
 * token. Never put it in an end-user app: the admin token must never reach an
 * end user's browser.
 */
export const UserRecovery: FC<UserRecoveryProps> = ({
  userId,
  client,
  appId,
  title = 'Two-factor recovery',
  onStepUpRequired,
  onComplete,
}) => {
  const { phase, ask, cancel, confirm, done } = useUserRecovery({ userId, client, appId, onStepUpRequired });

  const [copyResult, setCopyResult] = useState<'copied' | 'failed' | null>(null);
  const copyCode = async (code: string) => setCopyResult((await copyToClipboard(code)) ? 'copied' : 'failed');
  const finish = () => {
    setCopyResult(null);
    done();
  };

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  useEffect(() => {
    if (phase.kind === 'done') onCompleteRef.current?.(phase.action);
    if (phase.kind === 'code') onCompleteRef.current?.('bypass_code');
  }, [phase]);

  const state = ((current: UserRecoveryPhase): UserRecoveryViewState => {
    switch (current.kind) {
      case 'idle': {
        const actions: UserRecoveryActionView[] = (['reset_link', 'clear', 'bypass_code'] as const)
          .filter((action) => action !== 'reset_link' || Boolean(appId))
          .map((action) => ({ action, label: COPY[action].label, description: COPY[action].description }));
        return { kind: 'actions', label: 'Recovery actions', actions, onAction: ask };
      }
      case 'confirm':
      case 'working': {
        const copy = COPY[current.action];
        return {
          kind: 'confirm',
          message: copy.confirm,
          confirmLabel: copy.confirmLabel,
          cancelLabel: 'Cancel',
          tone: current.action === 'reset_link' ? 'default' : 'warning',
          busy: current.kind === 'working',
          onConfirm: () => void confirm(),
          onCancel: cancel,
        };
      }
      case 'done':
        if (current.action === 'reset_link') {
          return {
            kind: 'done',
            message: `Reset link sent. It works until ${formatDateTime(current.result.expires_at)}.`,
            detail: current.result.email_sent
              ? 'The user was emailed.'
              : 'The email could not be sent, so the user has no link. Try again, or issue a one-time code.',
            doneLabel: 'Done',
            onDone: done,
          };
        }
        return {
          kind: 'done',
          message: 'Second factors cleared. The user enrols again at their next sign-in.',
          doneLabel: 'Done',
          onDone: done,
        };
      case 'code':
        return {
          kind: 'code',
          message: 'Give this code to the user.',
          code: current.result.code,
          codeLabel: 'Bypass code',
          detail: `Shown once. It works once, until ${formatTime(current.result.expires_at)}.`,
          copyLabel: 'Copy',
          copiedLabel: 'Copied',
          copied: copyResult === 'copied',
          copyError: copyResult === 'failed' ? 'The code could not be copied. Select it and copy it by hand.' : null,
          doneLabel: 'Done',
          onCopy: () => void copyCode(current.result.code),
          onDone: finish,
        };
      case 'step_up':
        return {
          kind: 'step_up',
          message: 'Verify it is you first.',
          detail:
            "Recovering a user's two-factor authentication needs a recent sign-in with a second factor. Sign in again with one, then retry.",
          backLabel: 'Back',
          onBack: cancel,
        };
      case 'failed':
        return {
          kind: 'failed',
          message: failureMessage(current.error),
          retryLabel: 'Try again',
          backLabel: 'Back',
          onRetry: () => void confirm(),
          onBack: cancel,
        };
    }
  })(phase);

  return <UserRecoveryView state={state} title={title} />;
};
