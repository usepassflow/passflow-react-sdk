// Dev only (not in the package): an app that keeps its tokens in cookies, for the Playwright checks in a real browser.
// /cookie-app/<view>/<screen> shows one part of the SDK with the props an app would give it; the server's settings
// decide the delivery, so the same views serve a JSON app too. A test sets `window.cookieApp` before the page loads.
import { PassflowEvent, type PassflowSubscriber, Providers, type Tokens } from '@passflow/core';
import { useCallback, useEffect, useState } from 'react';
import { PassflowFlow, SignOutFlow, TwoFactorSetupFlow } from '@/components/flow';
import type { FlowLocation, FlowNavigate } from '@/components/flow/passflow/flow-router';
import { InvitationJoin, PushEnrolment, VerifyChallengeOTP } from '@/components/form';
import { LoginButton } from '@/components/login-button';
import { PassflowProvider } from '@/components/provider';
import { Button } from '@/components/ui';
import { VisuallyHidden } from '@/components/ui/visually-hidden';
import { useAppSettings, useAuth, useAuthCloudRedirect, useAuthLevel, usePassflow, useSignInEnding, useUser } from '@/hooks';
import { SignedInScreen } from './dev-signed-in';

declare global {
  interface Window {
    /** `target` is where a sign-in ends, `credentials` the tokens an app of its own sign-in hands over. */
    cookieApp?: { target: string; credentials: Tokens };
  }
}

const url = process.env.PASSFLOW_URL ?? 'http://localhost:5432';
const appId = process.env.PASSFLOW_APP_ID ?? 'test_app_id';
const user = { email: 'mailbox@example.com', password: 'Str0ngPassword!724' };

const view = window.location.pathname.split('/')[2] ?? '';
const prefix = `/cookie-app/${view}`;
const target = window.cookieApp?.target ?? '/account';

type ActionProps = { label: string; onClick: () => void };
const Action = ({ label, onClick }: ActionProps) => (
  <Button size='medium' variant='primary' type='button' onClick={onClick}>
    {label}
  </Button>
);

/** Numbers the clients in the order the page sees them, so a test can tell whether the provider replaced one. */
const clients: unknown[] = [];

/**
 * The flow on the app's own router, and the app's account page at `target`, where a signed-out user gets the sign-in form.
 * For the tests, hidden text says which client, scopes and session the page has.
 */
const ReturnPage = () => {
  const passflow = usePassflow();
  const { scopes } = useAppSettings();
  const { isSignedIn } = useAuth();
  const [location, setLocation] = useState<FlowLocation>({
    pathname: window.location.pathname,
    search: window.location.search,
  });
  const navigate = useCallback<FlowNavigate>((next, { replace }) => {
    window.history[replace ? 'replaceState' : 'pushState'](null, '', next.pathname + next.search);
    setLocation(next);
  }, []);
  if (!clients.includes(passflow)) clients.push(passflow);
  const hasSession = isSignedIn && passflow.isAuthenticated();
  const onAccountPage = location.pathname === target;

  return (
    <>
      <VisuallyHidden>{`Client ${clients.indexOf(passflow) + 1}`}</VisuallyHidden>
      <VisuallyHidden>{`Scopes: ${scopes?.join(' ') ?? ''}`}</VisuallyHidden>
      <VisuallyHidden>{hasSession ? 'Active session' : 'No active session'}</VisuallyHidden>
      {onAccountPage && hasSession ? (
        <SignedInScreen>
          <Button
            size='big'
            variant='primary'
            type='button'
            onClick={() =>
              void passflow.passwordlessSignIn({
                email: user.email,
                challenge_type: 'otp',
                redirect_url: window.location.href,
              })
            }
          >
            Request another code
          </Button>
        </SignedInScreen>
      ) : (
        <PassflowFlow
          pathPrefix={prefix}
          location={onAccountPage ? { pathname: `${prefix}/signin`, search: '' } : location}
          navigate={navigate}
          federatedLanding='login-page'
          redirectUrl={target}
        />
      )}
    </>
  );
};

const StartPage = () => {
  const passflow = usePassflow();
  return (
    <Action
      label='Continue with Google'
      onClick={() =>
        passflow.federatedAuthWithRedirect({
          provider: Providers.google,
          scopes: ['openid'],
          redirect_url: `${window.location.origin}/cookie-app/return/signin`,
        })
      }
    />
  );
};

/** An app with a sign-in of its own: it hands its tokens to the client and lets the SDK leave. */
const EndingPage = () => {
  const passflow = usePassflow();
  const { ending, finishSignIn } = useSignInEnding();
  const finish = () => {
    if (window.cookieApp) passflow.setTokens(window.cookieApp.credentials);
    void finishSignIn(null, target);
  };
  return (
    <>
      <Action label='Finish custom sign-in' onClick={finish} />
      <p>Ending: {ending}</p>
    </>
  );
};

const CloudPage = () => <Action label='Open hosted sign-in' onClick={useAuthCloudRedirect(url)} />;

const ApprovalsPage = () => {
  const { isSignedIn } = useAuth();
  const [removed, setRemoved] = useState(false);
  if (!isSignedIn) return <PassflowFlow pathPrefix={prefix} />;
  if (removed) return <p>Card removed</p>;
  return (
    <>
      <PushEnrolment serviceWorkerUrl='/passflow-push-sw.js?approval=/push/push-approval' />
      <Action label='Remove card' onClick={() => setRemoved(true)} />
    </>
  );
};

const AccountDetails = () => {
  const { id, email, phone } = useUser();
  const { name } = useAuthLevel();
  return <p>{[id, email, phone, name].join(' / ')}</p>;
};

/** The part of the SDK a view shows, for the views that also report the session and core's events. */
const Part = () => {
  const passflow = usePassflow();
  switch (view) {
    case 'account':
      return <AccountDetails />;
    case 'invite':
      return <InvitationJoin signInPath='/web/signin' />;
    case 'setup':
      return <TwoFactorSetupFlow signInPath='/web/signin' />;
    case 'button':
    case 'signin':
      // `?create` makes it a sign-up button.
      return new URLSearchParams(window.location.search).has('create') ? (
        <LoginButton signInLabel='Sign up' authRedirectOptions={{ prompt: 'create' }} />
      ) : (
        <LoginButton />
      );
    case 'child':
      return (
        <LoginButton>
          {({ label, error }) => (
            <Button size='medium' variant='primary' type='button'>
              {label}
              {error ? <span>App says: {error}</span> : null}
            </Button>
          )}
        </LoginButton>
      );
    case 'override':
      return <LoginButton authRedirectOptions={{ appId: 'another-app' }} />;
    case 'confirm':
      return <SignOutFlow passflow={passflow} />;
    case 'cloud':
      return <CloudPage />;
    case 'step':
    case 'handler':
      return <Action label='Load protected' onClick={() => void fetch('/api/protected').catch(() => undefined)} />;
    default:
      return null;
  }
};

const startsSignedIn = ['account', 'button', 'child', 'confirm', 'invite', 'step', 'handler', 'setup'].includes(view);

const PartPage = () => {
  const passflow = usePassflow();
  const { isSignedIn } = useAuth();
  const [started, setStarted] = useState(!startsSignedIn);
  const [events, setEvents] = useState<string[]>([]);

  useEffect(() => {
    const subscriber: PassflowSubscriber = {
      onAuthChange: (event, payload) => {
        if (event !== PassflowEvent.Error && event !== PassflowEvent.SignOut) return;
        const { operation = '' } = (payload ?? {}) as { operation?: string };
        setEvents((previous) => [...previous, `${event}:${operation}`]);
      },
    };
    passflow.subscribe(subscriber);
    return () => passflow.unsubscribe(subscriber);
  }, [passflow]);

  const start = async () => {
    await passflow.signIn(user);
    setStarted(true);
  };

  return (
    <>
      <p>{isSignedIn && passflow.isAuthenticated() ? 'Active session' : 'No active session'}</p>
      <p>Events: {events.join(',')}</p>
      {started ? <Part /> : <Action label='Start session' onClick={() => void start()} />}
    </>
  );
};

const Page = () => {
  switch (view) {
    case 'return':
      return <ReturnPage />;
    case 'start':
      return <StartPage />;
    case 'approvals':
      return <ApprovalsPage />;
    case 'ending':
      return <EndingPage />;
    case 'manual':
      return <VerifyChallengeOTP numInputs={6} shouldAutoFocus signUpPath='/web/signup' />;
    case 'guest':
      return <InvitationJoin signInPath='/web/signin' />;
    default:
      return <PartPage />;
  }
};

export const CookieApp = () =>
  view === 'standalone' ? (
    <SignOutFlow />
  ) : (
    <PassflowProvider
      url={url}
      appId={appId}
      deviceKey={view === 'approvals'}
      backend='/api'
      upgrade={{
        interceptFetch: true,
        ...(view === 'handler' ? { onSignInRequired: () => window.location.assign('/app-login') } : {}),
      }}
      signInRequired={false}
    >
      <Page />
    </PassflowProvider>
  );
