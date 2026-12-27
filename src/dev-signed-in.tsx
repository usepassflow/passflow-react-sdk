// Dev only (not in the package): what the demo apps show once the user is signed in, drawn by the SDK with the SDK's texts.
// /email-verification-complete is the app's page a sign-in goes to in the Playwright use cases.
import type { FC, PropsWithChildren } from 'react';
import { PageFrame } from '@/components/form/page-frame';
import { SIGNED_IN_MESSAGE, SignInEndingScreen } from '@/components/form/signed-in';
import { LoginCard } from '@/components/ui/login-screen/shared';
import { PassflowProvider } from './components/provider';

/** The signed-in page of a demo app: the SDK's title over a card with the app's own button, the only text the app gives. */
export const SignedInScreen: FC<PropsWithChildren> = ({ children }) => (
  <PageFrame title={SIGNED_IN_MESSAGE}>
    <LoginCard centered>{children}</LoginCard>
  </PageFrame>
);

/** It leaves the address and the stored tokens alone, so a use case can check what the sign-in left there. */
export const SignedInApp = () => (
  <PassflowProvider
    url={process.env.PASSFLOW_URL ?? 'http://localhost:5432'}
    appId={process.env.PASSFLOW_APP_ID ?? 'test_app_id'}
    parseQueryParams={false}
    signInRequired={false}
  >
    <SignInEndingScreen ending='signed-in' onRetry={() => undefined} />
  </PassflowProvider>
);
