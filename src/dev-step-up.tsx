// Dev only (not in the package): an app page at /step-up whose own API (`/api`) may answer with a step-up challenge, for
// the Playwright checks of the in-app step-up dialog in a real browser. It mounts a PassflowFlow under /step-up/auth, so
// the app has its own sign-in route; `?flow=0` leaves the flow out, and a sign-in that a step-up requires then goes through the hosted login.
// `?plain` leaves out the SDK's page frame, which loads the login theme: the page is then as unthemed as an app's own.
// `?own` gives the app a sign-in of its own (`upgrade.onSignInRequired`), which opens /step-up/auth/signin.
// `?bff=1` runs it in token-exchange (BFF) mode, where the step-up continues on the hosted sign-in; `?landing=<url>` is
// where that step-up comes back to (`upgrade.stepUpRedirectUrl`). `?url=<passflow url>` and `?app=<app id>` point it at
// another Passflow server.
import { isUpgradeSignInRequired } from '@passflow/core';
import { useState, useSyncExternalStore } from 'react';
import { PassflowFlow } from '@/components/flow';
import { Button } from '@/components/ui';
import { VisuallyHidden } from '@/components/ui/visually-hidden';
import { useAuth } from '@/hooks';
import { PassflowProvider } from './components/provider';
import { SignedInScreen } from './dev-signed-in';

const params = new URLSearchParams(window.location.search);
const withFlow = params.get('flow') !== '0';
const plain = params.has('plain');
const ownSignIn = params.has('own') ? () => window.location.assign('/step-up/auth/signin') : undefined;
const bff = params.get('bff') === '1';
const landing = params.get('landing') ?? undefined;
const passflowUrl = params.get('url') ?? window.location.origin;
const appId = params.get('app') ?? 'step-up-app';

// How the last protected call settled: `sign-in-required` when core settled its step-up that way, else its status or
// the code of the error it rejected with. The page says it only in hidden text, for the tests. It is also kept on the root
// element, which outlives this page once the app navigates away.
const settled = (result: string) => {
  document.documentElement.dataset.protectedResult = result;
  return result;
};

const ProtectedCall = () => {
  const [result, setResult] = useState('');
  const loadProtected = () => {
    setResult('loading');
    void fetch('/api/protected').then(
      (response) => setResult(settled(isUpgradeSignInRequired(response) ? 'sign-in-required' : String(response.status))),
      (error: { code?: unknown }) => setResult(settled(typeof error?.code === 'string' ? error.code : 'failed')),
    );
  };
  const button = (
    <Button size='big' variant='primary' type='button' onClick={loadProtected}>
      Load protected
    </Button>
  );
  return (
    <>
      {plain ? button : <SignedInScreen>{button}</SignedInScreen>}
      <div data-testid='protected-result'>
        <VisuallyHidden>{result}</VisuallyHidden>
      </div>
    </>
  );
};

// PassflowFlow announces each move of the address with a popstate event.
const subscribeToPath = (onChange: () => void) => {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
};

/** Signed out, /step-up asks for the sign-in in place. In BFF mode the page holds no tokens, so it cannot tell and always shows. */
const Page = () => {
  const { isAuthenticated } = useAuth();
  const onAppPage = useSyncExternalStore(subscribeToPath, () => window.location.pathname) === '/step-up';
  if (onAppPage && !bff && !isAuthenticated()) {
    return <PassflowFlow routerType='memory' redirectUrl='/step-up' />;
  }
  return (
    <>
      {onAppPage ? <ProtectedCall /> : null}
      {withFlow ? <PassflowFlow pathPrefix='/step-up/auth' /> : null}
    </>
  );
};

export const StepUpApp = () => (
  <PassflowProvider
    url={passflowUrl}
    appId={appId}
    backend='/api'
    upgrade={{ interceptFetch: true, stepUpRedirectUrl: landing, onSignInRequired: ownSignIn }}
    tokenExchange={bff ? { enabled: true, callbackUrl: '/api/auth/callback' } : undefined}
    parseQueryParams={false}
    signInRequired={false}
  >
    <Page />
  </PassflowProvider>
);
