import { type FC, useEffect, useRef, useState } from 'react';
import { type UserRecoveryActionView, UserRecoveryView, type UserRecoveryViewState } from '@/components/ui';
import { type UserRecoveryAction, type UserRecoveryPhase, useUserRecovery } from '@/hooks/use-user-recovery';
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
   * "confirm it's you" notice. Without it, the step-up dialog of the enclosing
   * `PassflowProvider` is used (level 2). Where no dialog is installed (outside
   * a provider, or in token-exchange mode without `backend`), the notice is shown.
   */
  onStepUpRequired?: () => Promise<boolean>;
  /** Called after an action succeeded on the server. */
  onComplete?: (action: UserRecoveryAction) => void;
};

const COPY: Record<UserRecoveryAction, { label: string; description: string }> = {
  reset_link: {
    label: 'Email a reset link',
    description: 'Lets the user set up a new authenticator app. Works for 24 hours and removes their trusted devices.',
  },
  clear: {
    label: 'Reset two-factor',
    description:
      'Removes their authenticator app, recovery codes and trusted devices. They set up two-factor again at their next sign-in. Passkeys stay.',
  },
  bypass_code: {
    label: 'Create a one-time code',
    description: 'Lets the user sign in once without two-factor, within 15 minutes.',
  },
};

type Confirmation = { message: string; warning: string; confirmLabel: string; tone: 'warning' | 'default' };

const CONFIRM: Record<UserRecoveryAction, Confirmation> = {
  reset_link: {
    message: 'Email this user a reset link?',
    warning: 'This removes their trusted devices.',
    confirmLabel: 'Email link',
    tone: 'default',
  },
  clear: {
    message: 'Reset two-factor for this user?',
    warning: 'This removes their authenticator app, recovery codes and trusted devices.',
    confirmLabel: 'Reset',
    tone: 'warning',
  },
  bypass_code: {
    message: 'Create a one-time code for this user?',
    warning: 'The code signs them in once without two-factor.',
    confirmLabel: 'Create code',
    tone: 'default',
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

/** The line for a refused action, and whether running the same action again at once can help. */
const failure = (error: unknown): { message: string; retryable: boolean } => {
  const generic = { message: 'Something went wrong.', retryable: true };
  if (!(error instanceof UserRecoveryError)) return generic;
  if (error.status === 429 || error.id === USER_RECOVERY_RATE_LIMITED_ERROR_ID) {
    if (error.retryAfter === undefined) return { message: 'Too many tries. Try again later.', retryable: false };
    const minutes = Math.max(1, Math.ceil(error.retryAfter / 60));
    return {
      message: `Too many tries. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
      retryable: false,
    };
  }
  if (error.status === 501 || error.id === USER_RECOVERY_AUDIT_LOG_MISSING_ERROR_ID) {
    return { message: 'Two-factor recovery is off on this server.', retryable: false };
  }
  if (error.status === 404) return { message: "We couldn't find this user.", retryable: false };
  if (error.status === 400) {
    return { message: error.message.trim() || "This service can't email a reset link.", retryable: false };
  }
  return generic;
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
 * Lets an administrator help a user who lost their second factor: email a reset
 * link, reset two-factor, or create a one-time code. Every action asks for
 * confirmation in place before it runs. Resetting two-factor confirms with a
 * red button, because it removes the user's authenticator app, recovery codes
 * and trusted devices.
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

  const actionsState = (): UserRecoveryViewState => {
    const actions: UserRecoveryActionView[] = (['reset_link', 'clear', 'bypass_code'] as const)
      .filter((action) => action !== 'reset_link' || Boolean(appId))
      .map((action) => ({ action, ...COPY[action] }));
    return {
      kind: 'actions',
      label: 'Recovery actions',
      note: "Confirm the user's identity first.",
      actions,
      onAction: ask,
    };
  };

  const state = ((current: UserRecoveryPhase): UserRecoveryViewState => {
    switch (current.kind) {
      case 'idle':
        return actionsState();
      case 'confirm':
      case 'working':
        return {
          kind: 'confirm',
          ...CONFIRM[current.action],
          cancelLabel: 'Cancel',
          busy: current.kind === 'working',
          onConfirm: () => void confirm(),
          onCancel: cancel,
        };
      case 'done':
        if (current.action === 'clear') {
          return {
            kind: 'done',
            message: 'Recovery started for the user.',
            detail: "They'll set up two-factor again at their next sign-in.",
            doneLabel: 'Close',
            onDone: done,
          };
        }
        if (!current.result.email_sent) {
          return {
            kind: 'failed',
            message: "We couldn't email the reset link. Go back to try again or create a one-time code.",
            backLabel: 'Back',
            onBack: done,
          };
        }
        return {
          kind: 'done',
          message: 'Recovery started for the user.',
          detail: `We emailed them a reset link. It works until ${formatDateTime(current.result.expires_at)}.`,
          doneLabel: 'Close',
          onDone: done,
        };
      case 'code':
        return {
          kind: 'code',
          message: 'Give this code to the user.',
          code: current.result.code,
          codeLabel: 'One-time code',
          detail: `It works once, until ${formatTime(current.result.expires_at)}. You won't see it again.`,
          copyLabel: 'Copy',
          copiedLabel: 'Copied.',
          copied: copyResult === 'copied',
          copyError: copyResult === 'failed' ? "We couldn't copy the code. Select it and copy it." : null,
          doneLabel: 'Close',
          onCopy: () => void copyCode(current.result.code),
          onDone: finish,
        };
      case 'step_up':
        return {
          kind: 'step_up',
          message: "Confirm it's you first.",
          detail: 'Sign in with two-factor, then try again.',
          backLabel: 'Back',
          onBack: cancel,
        };
      case 'failed': {
        const { message, retryable } = failure(current.error);
        if (!retryable) return { kind: 'failed', message, backLabel: 'Back', onBack: cancel };
        return {
          kind: 'failed',
          message,
          retryLabel: 'Try again',
          backLabel: 'Back',
          onRetry: () => void confirm(),
          onBack: cancel,
        };
      }
    }
  })(phase);

  return <UserRecoveryView state={state} title={title} />;
};
