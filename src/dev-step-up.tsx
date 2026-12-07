// Dev only (not in the package): an app page at /step-up whose own API (`/api`) may answer with a step-up challenge, for
// the Playwright checks of the in-app step-up dialog in a real browser. It mounts a PassflowFlow under /step-up/auth, so
// the app has its own sign-in route; `?flow=0` leaves the flow out, and the app then signs in through the hosted login.
// `?bff=1` runs it in token-exchange (BFF) mode, where the step-up continues on the hosted sign-in; `?landing=<url>` is
// where that step-up comes back to (`upgrade.stepUpRedirectUrl`). `?url=<passflow url>` and `?app=<app id>` point it at
// another Passflow server.
import { isUpgradeSignInRequired } from '@passflow/core';
import { useState } from 'react';
import { PassflowFlow } from '@/components/flow';
import { PassflowProvider } from './components/provider';

const params = new URLSearchParams(window.location.search);
const withFlow = params.get('flow') !== '0';
const bff = params.get('bff') === '1';
const landing = params.get('landing') ?? undefined;
const passflowUrl = params.get('url') ?? window.location.origin;
const appId = params.get('app') ?? 'step-up-app';

// How the last protected call settled: `sign-in-required` when core settled its step-up that way, else its status or
// the code of the error it rejected with. Also kept on the root element, which outlives this button once the app
// navigates away.
const settled = (result: string) => {
  document.documentElement.dataset.protectedResult = result;
  return result;
};

const ProtectedCall = () => {
  const [result, setResult] = useState('');
  if (window.location.pathname !== '/step-up') return null;
  return (
    <>
      <button
        type='button'
        onClick={() => {
          setResult('loading');
          void fetch('/api/protected').then(
            (response) => setResult(settled(isUpgradeSignInRequired(response) ? 'sign-in-required' : String(response.status))),
            (error: { code?: unknown }) => setResult(settled(typeof error?.code === 'string' ? error.code : 'failed')),
          );
        }}
      >
        Load protected
      </button>
      <p data-testid='protected-result'>{result}</p>
    </>
  );
};

export const StepUpApp = () => (
  <PassflowProvider
    url={passflowUrl}
    appId={appId}
    backend='/api'
    upgrade={{ interceptFetch: true, stepUpRedirectUrl: landing }}
    tokenExchange={bff ? { enabled: true, callbackUrl: '/api/auth/callback' } : undefined}
    parseQueryParams={false}
  >
    <ProtectedCall />
    {withFlow ? <PassflowFlow pathPrefix='/step-up/auth' /> : null}
  </PassflowProvider>
);
