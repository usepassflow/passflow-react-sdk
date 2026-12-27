// Dev only (not in the package): the sign-in approvals host at /push, with device keys on, for the Playwright checks in a
// real browser. /push/enrol is an app's own page with the SDK's PushEnrolment (signed out it offers the sign-in); every
// other /push path is a PassflowFlow, which serves sign-in, the second factor and the approval page.

import { PassflowFlow } from '@/components/flow';
import { PushEnrolment } from '@/components/form';
import { useAuth } from '@/hooks';
import { PassflowProvider } from './components/provider';

const url = process.env.PASSFLOW_URL ?? 'http://localhost:5432';
const appId = process.env.PASSFLOW_APP_ID ?? 'test_app_id';

const EnrolPage = () => {
  const { isSignedIn } = useAuth();
  if (!isSignedIn) return <a href='/push/signin'>Sign in</a>;
  return <PushEnrolment serviceWorkerUrl='/passflow-push-sw.js?approval=/push/push-approval' />;
};

export const PushApp = () => (
  <PassflowProvider url={url} appId={appId} router='react-router' deviceKey signInRequired={false}>
    {window.location.pathname.startsWith('/push/enrol') ? <EnrolPage /> : <PassflowFlow pathPrefix='/push' />}
  </PassflowProvider>
);
