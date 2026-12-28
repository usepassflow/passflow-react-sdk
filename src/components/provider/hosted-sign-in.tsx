import { type FC, useEffect, useRef, useState } from 'react';
import { LoginScreen, type LoginScreenProps } from '@/components/ui';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { passwordlessSignInFailedMessage, setupErrorMessage, setupErrorMessageFrom } from '@/utils/auth-error';

/** `setup` has no button: trying again changes nothing. */
type HostedSignInView = 'starting' | 'failed' | 'setup' | 'signed-out';

type HostedSignInProps = {
  /** Goes to the hosted sign-in page. Rejects when it cannot. */
  start: () => Promise<void>;
  /** `starting` starts it at once, the others wait for the button. Read once, when the screen mounts. */
  initial: Exclude<HostedSignInView, 'setup'>;
  /** What to do when the browser's Back restores this page, in place of showing the button. */
  onRestored?: () => void;
};

/** The way to the hosted sign-in page, for a page of the app that nobody is signed in on. */
export const HostedSignIn: FC<HostedSignInProps> = ({ start, initial, onRestored }) => {
  const chrome = useLoginChrome();
  const [view, setView] = useState<HostedSignInView>(initial);
  // StrictMode runs the effect twice, and a second start would overwrite the proof key of the first.
  const hasStarted = useRef(false);

  const go = () => {
    setView('starting');
    // Any failure but a setup error is reported only by core's Error event.
    start().catch((error) => setView(setupErrorMessageFrom(error) === null ? 'failed' : 'setup'));
  };

  const restoredRef = useRef(onRestored);
  restoredRef.current = onRestored;
  useEffect(() => {
    if (initial === 'starting' && !hasStarted.current) {
      hasStarted.current = true;
      go();
    }
    // The browser's Back can restore this page as it was left: the button must work again.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      if (restoredRef.current) restoredRef.current();
      else setView(initial === 'starting' ? 'signed-out' : initial);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const screens: Record<HostedSignInView, { title: string; state: LoginScreenProps['state'] }> = {
    starting: {
      title: 'Taking you to sign-in',
      state: {
        kind: 'status',
        tone: 'working',
        message: 'One moment.',
        testId: 'hosted-sign-in-starting',
        primaryAction: { label: 'Sign in', busy: true, onClick: go },
      },
    },
    failed: {
      title: 'We could not sign you in',
      state: {
        kind: 'status',
        tone: 'error',
        message: passwordlessSignInFailedMessage,
        testId: 'sign-in-return-failed',
        primaryAction: { label: 'Sign in again', onClick: go },
      },
    },
    setup: {
      title: 'We could not sign you in',
      state: { kind: 'status', tone: 'error', message: setupErrorMessage, testId: 'sign-in-return-failed' },
    },
    'signed-out': {
      title: 'You are signed out',
      state: {
        kind: 'status',
        tone: 'info',
        infoIcon: 'info',
        message: 'Sign in to continue.',
        testId: 'hosted-sign-in-signed-out',
        primaryAction: { label: 'Sign in', onClick: go },
      },
    },
  };
  const { title, state } = screens[view];
  return <LoginScreen chrome={{ ...chrome, title }} state={state} />;
};
