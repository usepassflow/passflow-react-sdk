import type { PassflowError } from '@passflow/core';
import type { FC } from 'react';
import { LoginScreen, type LoginScreenProps } from '@/components/ui';
import { useAppSettings } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { passwordlessSignInFailedMessage, serverFailureMessageFrom } from '@/utils';

const StatusScreen: FC<Pick<LoginScreenProps, 'state'> & { title: string }> = ({ title, state }) => {
  // The first screen of a page: nothing before it has loaded the app's look.
  useAppSettings();
  return <LoginScreen chrome={{ title, ...useLoginChrome() }} state={state} />;
};

/** The loading screen alone. It reads no settings: that would change the scopes of a sign-in that starts next. */
export const SessionLoadingView: FC = () => (
  <LoginScreen
    chrome={{ title: 'Checking your session', ...useLoginChrome() }}
    state={{ kind: 'status', tone: 'working', message: 'One moment.', testId: 'session-loading' }}
  />
);

/** The page waits for the first read of its session. */
export const SessionLoadingScreen: FC = () => {
  useAppSettings();
  return <SessionLoadingView />;
};

export type SessionErrorScreenProps = {
  error?: PassflowError;
  onRetry: () => void;
  /** Offered only for a 403: another account may be allowed where this one is not. */
  onSignInAgain?: () => void;
};

/** The session could not be read. */
export const SessionErrorScreen: FC<SessionErrorScreenProps> = ({ error, onRetry, onSignInAgain }) => (
  <StatusScreen
    title='We could not check your session'
    state={{
      kind: 'status',
      tone: 'error',
      message: serverFailureMessageFrom(error) ?? (error?.message || 'Try again later.'),
      recoverable: true,
      onRetry,
      secondaryAction: onSignInAgain && error?.status === 403 ? { label: 'Sign in again', onClick: onSignInAgain } : undefined,
      testId: 'session-error',
    }}
  />
);

/** A sign-in that came back to this page and could not be completed. */
export const LandingFailedScreen: FC<{ onSignInAgain: () => void }> = ({ onSignInAgain }) => (
  <StatusScreen
    title='We could not sign you in'
    state={{
      kind: 'status',
      tone: 'error',
      message: passwordlessSignInFailedMessage,
      primaryAction: { label: 'Sign in again', onClick: onSignInAgain },
      testId: 'landing-failed',
    }}
  />
);
