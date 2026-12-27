// Dev only (not in the package): the hosted login page with its cookie session, for the Playwright checks in a real
// browser. /cookie-login/bank-lock/keys, /cookie-login/bank-lock?tenant_id=&request_id= and /cookie-login/push-enrolment
// are the host's own pages, which wait for the session themselves; /cookie-login/signout is the sign-out confirmation;
// every other /cookie-login path is a PassflowFlow. `?appid=` or PASSFLOW_APP_ID names the app, else it is read from the
// server's settings. `?url=` or PASSFLOW_URL names the server, else it is this origin.
import { type FC, type PropsWithChildren, useEffect, useState } from 'react';
import { PassflowFlow, SignOutFlow } from '@/components/flow';
import { BankLockKeysPage, BankLockRequestPage, PushEnrolment } from '@/components/form';
import { SessionErrorScreen, SessionLoadingScreen } from '@/components/form/hosted-session';
import { useAuth, usePassflow } from '@/hooks';
import { PassflowProvider } from './components/provider';

const prefix = '/cookie-login';
const params = new URLSearchParams(window.location.search);
const page = window.location.pathname.slice(prefix.length).replace(/\/$/, '');

/** Opens the form even over a live session, and comes back to this page. */
const signIn = () => {
  const search = new URLSearchParams({ prompt: 'login', redirectto: window.location.href });
  for (const name of ['appid', 'url']) {
    const value = params.get(name);
    if (value) search.set(name, value);
  }
  window.location.assign(`${prefix}/signin?${search}`);
};

/**
 * A signed-out person goes straight to the form. Once opened, the page stays through later and failed reads. When the
 * session is known to be gone, the provider's `onSignInRequired` leaves for the form.
 */
const SignedIn: FC<PropsWithChildren> = ({ children }) => {
  const passflow = usePassflow();
  const { isSignedIn, isSessionLoading, sessionError, retrySession } = useAuth();
  const [opened, setOpened] = useState(false);
  if (isSignedIn && !isSessionLoading && !opened) setOpened(true);
  const needsSignIn = !opened && !isSignedIn && !isSessionLoading && !sessionError;
  useEffect(() => {
    if (needsSignIn) signIn();
  }, [needsSignIn]);

  if (opened && passflow.hostedSession?.state.status !== 'signed-out') return children;
  if (sessionError && !isSessionLoading) {
    return <SessionErrorScreen error={sessionError} onRetry={retrySession} onSignInAgain={signIn} />;
  }
  // Also while the browser leaves for the form.
  return <SessionLoadingScreen />;
};

const Page = () => {
  switch (page) {
    case '/bank-lock/keys':
      return (
        <SignedIn>
          <BankLockKeysPage />
        </SignedIn>
      );
    case '/bank-lock':
      return (
        <SignedIn>
          <BankLockRequestPage tenantId={params.get('tenant_id') ?? ''} requestId={params.get('request_id') ?? ''} />
        </SignedIn>
      );
    case '/push-enrolment':
      return (
        <SignedIn>
          <PushEnrolment serviceWorkerUrl={`/passflow-push-sw.js?approval=${prefix}/push-approval`} />
        </SignedIn>
      );
    case '/signout':
      return <SignOutFlow />;
    default:
      return <PassflowFlow pathPrefix={prefix} federatedDisplayMode='redirect' federatedLanding='login-page' />;
  }
};

export const CookieLoginApp = () => (
  <PassflowProvider
    url={params.get('url') ?? process.env.PASSFLOW_URL ?? window.location.origin}
    appId={params.get('appid') || process.env.PASSFLOW_APP_ID || undefined}
    hostedSession
    deviceKey
    upgrade={{ onSignInRequired: signIn }}
  >
    <Page />
  </PassflowProvider>
);
