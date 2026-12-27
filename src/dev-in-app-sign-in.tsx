// Dev only (not in the package): an app page at /in-app that shows PassflowFlow to a signed-out user and the
// LoginButton in the SDK's page frame to a signed-in one, with a provider on the default router. The sign-in returns to
// a full address on this origin, for the Playwright checks of where a sign-in ends. `?router=hash|memory` picks the
// flow's history, `?router=controlled-hash` has the page own a hash history and pass the flow its location and navigate,
// as an app router in hash mode does, and `?to=` names the address; with no `to` it is this page. `?google=redirect`
// turns the browser's own Google picker off.
// `?button` shows the LoginButton above the flow too, without the frame, and keeps it mounted across the sign-in.
import { useSyncExternalStore } from 'react';
import { PassflowFlow } from '@/components/flow';
import { createHashHistory } from '@/components/flow/passflow/flow-router';
import { LoginButton } from '@/components/login-button';
import { PassflowProvider } from '@/components/provider';
import { useAuth } from '@/hooks';
import { SignedInScreen } from './dev-signed-in';

const url = process.env.PASSFLOW_URL ?? 'http://localhost:5432';
const appId = process.env.PASSFLOW_APP_ID ?? 'test_app_id';

const params = new URLSearchParams(window.location.search);
const router = params.get('router');
const routerType = router === 'hash' || router === 'memory' ? router : 'browser';
const target = params.get('to') ?? `${window.location.origin}/in-app`;

const appHistory = createHashHistory();

const ControlledHashFlow = () => {
  const location = useSyncExternalStore(appHistory.subscribe, appHistory.read);
  return <PassflowFlow location={location} navigate={appHistory.navigate} successAuthRedirect={target} />;
};

const InAppPage = () => {
  const { isSignedIn } = useAuth();
  const flow =
    router === 'controlled-hash' ? (
      <ControlledHashFlow />
    ) : (
      <PassflowFlow routerType={routerType} successAuthRedirect={target} />
    );
  // With `?button` the button stays where it is in the tree, so that the sign-in does not mount it again.
  if (isSignedIn && !params.has('button')) {
    return (
      <SignedInScreen>
        <LoginButton />
      </SignedInScreen>
    );
  }
  return (
    <>
      {params.has('button') && <LoginButton />}
      {!isSignedIn && flow}
    </>
  );
};

export const InAppSignInApp = () => (
  <PassflowProvider url={url} appId={appId} federatedSignInMode={params.get('google') === 'redirect' ? 'redirect' : undefined}>
    <InAppPage />
  </PassflowProvider>
);
