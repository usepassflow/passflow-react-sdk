import type { LoginScreenProps } from '@/components/ui';
import type { UseSignOutProps } from '@/hooks/use-sign-out';
import { signOutInfoFailedMessage } from '@/utils/auth-error';

/**
 * Maps sign-out state onto the shared LoginScreen. Pure: every visual decision lives in LoginScreen, every protocol
 * decision lives in useSignOut, and this file is only the translation between them.
 */
export const getSignOutLoginScreenProps = (signOut: UseSignOutProps): LoginScreenProps | null => {
  if (signOut.status === 'loading') {
    return {
      chrome: { title: 'Sign out' },
      state: { kind: 'status', tone: 'working', message: 'Loading…', testId: 'sign-out-loading' },
    };
  }

  if (signOut.status === 'info-failed') {
    return {
      chrome: { title: 'Sign out' },
      state: {
        kind: 'status',
        tone: 'error',
        message: signOut.error ?? signOutInfoFailedMessage,
        recoverable: true,
        retryLabel: 'Try again',
        onRetry: signOut.retry,
        secondaryAction: { label: 'Cancel', onClick: signOut.cancel },
        testId: 'sign-out-info-failed',
      },
    };
  }

  if (signOut.status === 'redirecting') {
    return {
      chrome: { title: 'Signing you out' },
      state: {
        kind: 'status',
        tone: 'working',
        message: 'Signing you out…',
        detail: 'You can close this page if it does not continue on its own.',
        testId: 'sign-out-redirecting',
      },
    };
  }

  const info = signOut.info;
  if (!info) return null;

  return {
    chrome: {
      title: info.app_name ? `Sign out of ${info.app_name}?` : 'Sign out?',
      subtitle: info.account ? `Signed in as ${info.account}` : undefined,
    },
    state: {
      kind: 'sign-out',
      busy: signOut.status === 'signing-out',
      error: signOut.error,
      confirmLabel: 'Sign out',
      busyLabel: 'Signing out…',
      cancelLabel: 'Cancel',
      testId: 'sign-out-screen',
      confirmTestId: 'sign-out-confirm',
      cancelTestId: 'sign-out-cancel',
      onConfirm: () => void signOut.confirm(),
      onCancel: signOut.cancel,
    },
  };
};
