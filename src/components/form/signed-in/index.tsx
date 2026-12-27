import { SERVICE_UNAVAILABLE_MESSAGE } from '@passflow/core';
import type { FC } from 'react';
import { LoginScreen, type LoginScreenProps } from '@/components/ui';
import { useAppSettings, usePassflow } from '@/hooks';
import type { SignInEnding } from '@/hooks/use-sign-in-ending';
import { setupErrorMessage } from '@/utils';
import { logoAlt } from '@/utils/logo-alt';
import { SessionErrorScreen } from '../hosted-session';

export const SIGNED_IN_MESSAGE = "You're signed in";

const COULD_NOT_FINISH = 'We could not finish your sign-in';
const JOINED = "You've joined the workspace";
const ADDRESS_REFUSED = 'This service does not allow the address it was asked to return to. Contact your administrator.';

type ScreenEnding = Exclude<SignInEnding, 'none' | 'session-error'>;

const screens: Record<
  ScreenEnding,
  (onRetry: () => void, onSignInAgain?: () => void) => Pick<LoginScreenProps, 'state'> & { title: string }
> = {
  checking: () => ({
    title: 'Finishing your sign-in',
    state: { kind: 'status', tone: 'working', message: 'One moment.', testId: 'sign-in-checking' },
  }),
  'signed-in': () => ({
    title: SIGNED_IN_MESSAGE,
    state: { kind: 'status', tone: 'success', message: 'You can close this page.', testId: 'signed-in' },
  }),
  refused: () => ({
    title: COULD_NOT_FINISH,
    state: {
      kind: 'status',
      tone: 'error',
      message: ADDRESS_REFUSED,
      testId: 'sign-in-refused',
    },
  }),
  unavailable: (onRetry) => ({
    title: COULD_NOT_FINISH,
    state: {
      kind: 'status',
      tone: 'error',
      message: 'We could not check where to send you. Try again.',
      recoverable: true,
      retryLabel: 'Try again',
      onRetry,
      testId: 'sign-in-unavailable',
    },
  }),
  'service-unavailable': (onRetry) => ({
    title: COULD_NOT_FINISH,
    state: {
      kind: 'status',
      tone: 'error',
      message: SERVICE_UNAVAILABLE_MESSAGE,
      recoverable: true,
      retryLabel: 'Try again',
      onRetry,
      testId: 'sign-in-service-unavailable',
    },
  }),
  setup: () => ({
    title: COULD_NOT_FINISH,
    state: { kind: 'status', tone: 'error', message: setupErrorMessage, testId: 'sign-in-setup' },
  }),
  'start-from-app': () => ({
    title: 'Start the sign-in from the service',
    state: {
      kind: 'status',
      tone: 'info',
      infoIcon: 'info',
      message: 'Open the service you want to use and sign in from there.',
      testId: 'start-from-app',
    },
  }),
  'joined-refused': () => ({
    title: JOINED,
    state: { kind: 'status', tone: 'info', infoIcon: 'info', message: ADDRESS_REFUSED, testId: 'joined-refused' },
  }),
  'joined-signed-out': (_onRetry, onSignInAgain) => ({
    title: JOINED,
    state: {
      kind: 'status',
      tone: 'success',
      message: 'Sign in again to continue.',
      detail: 'If your password no longer works, choose Forgot Password.',
      primaryAction: onSignInAgain && { label: 'Sign in again', onClick: onSignInAgain },
      testId: 'joined-signed-out',
    },
  }),
};

/** The sign-in was accepted, but the session it made could not be read. */
const SessionErrorEnding: FC<{ onRetry: () => void }> = ({ onRetry }) => {
  const session = usePassflow().hostedSession?.state;
  return <SessionErrorScreen error={session?.status === 'error' ? session.error : undefined} onRetry={onRetry} />;
};

type EndingScreenProps<Ending> = {
  ending: Ending;
  onRetry: () => void;
  /** For `joined-signed-out`, which only a join ends in. */
  onSignInAgain?: () => void;
};

const EndingScreen: FC<EndingScreenProps<ScreenEnding>> = ({ ending, onRetry, onSignInAgain }) => {
  const { currentStyles, loginAppTheme } = useAppSettings();
  const { title, state } = screens[ending](onRetry, onSignInAgain);

  return (
    <LoginScreen
      chrome={{
        title,
        customCss: currentStyles?.custom_css,
        customLogo: currentStyles?.logo_url,
        customLogoAlt: logoAlt(loginAppTheme?.application_name),
        removeBranding: loginAppTheme?.remove_passflow_logo,
      }}
      state={state}
    />
  );
};

/** How a sign-in ended, when that is not a redirect. See `useSignInEnding`. */
export const SignInEndingScreen: FC<EndingScreenProps<Exclude<SignInEnding, 'none'>>> = ({ ending, onRetry, onSignInAgain }) =>
  ending === 'session-error' ? (
    <SessionErrorEnding onRetry={onRetry} />
  ) : (
    <EndingScreen ending={ending} onRetry={onRetry} onSignInAgain={onSignInAgain} />
  );
