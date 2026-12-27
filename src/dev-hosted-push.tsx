// Dev only (not in the package): the hosted login's sign-in flow and its sign-in approvals page under /hosted-push, for
// the Playwright checks in a real browser. Signed out, /hosted-push/push-enrolment sends the user to sign in and back.
// Keep it in step with login-app/src/App.tsx in the server repo. Two simplifications: approvals are always on, where that
// app reads its settings first, and its `<main>` wrapper around PushEnrolment is dropped.
import { useEffect, useSyncExternalStore } from 'react';
import { PassflowFlow } from '@/components/flow';
import { PushEnrolment } from '@/components/form';
import { useAuth } from '@/hooks';
import { PassflowProvider } from './components/provider';

const PREFIX = '/hosted-push';
const ENROLMENT_PATH = `${PREFIX}/push-enrolment`;

const params = new URLSearchParams(window.location.search);
const appId = params.get('appid') || undefined;

// PassflowFlow moves the address with pushState and announces each move with a popstate event.
const subscribeToPath = (onChange: () => void) => {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
};
const readPath = () => window.location.pathname;

const EnrolmentPage = () => {
  const { isSignedIn, isLoading } = useAuth();
  useEffect(() => {
    if (isLoading || isSignedIn) return;
    const app: Record<string, string> = appId ? { appid: appId } : {};
    const appQuery = new URLSearchParams(app).toString();
    const back = appQuery ? `${ENROLMENT_PATH}?${appQuery}` : ENROLMENT_PATH;
    window.location.replace(`${PREFIX}/signin?${new URLSearchParams({ ...app, redirectto: back })}`);
  }, [isLoading, isSignedIn]);
  if (!isSignedIn) return null;
  return <PushEnrolment serviceWorkerUrl='/web/passflow-push-sw.js?approval=/web/push-approval' serviceWorkerScope='/web/' />;
};

export const HostedPushApp = () => {
  const isEnrolment = useSyncExternalStore(subscribeToPath, readPath) === ENROLMENT_PATH;
  return (
    <PassflowProvider
      url={window.location.origin}
      appId={appId}
      scopes={['openid', 'profile', 'id', 'offline']}
      deviceKey
      upgrade={isEnrolment || undefined}
      signInRequired={false}
    >
      {isEnrolment ? (
        <EnrolmentPage />
      ) : (
        <PassflowFlow
          pathPrefix={PREFIX}
          redirectUrl={params.get('redirectto') || undefined}
          federatedDisplayMode='redirect'
          federatedLanding='login-page'
        />
      )}
    </PassflowProvider>
  );
};
