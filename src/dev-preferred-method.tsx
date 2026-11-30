// Dev only (not in the package): an app's own page at /preferred-method, with no PassflowFlow. Signed out it offers the
// hosted sign-in; signed in it drops in the SDK's preferred two-factor method form, for the Playwright checks in a real
// browser.
import { TwoFactorPreferredMethodForm } from '@/components/form';
import { useAuth, usePassflow } from '@/hooks';
import { startHostedSignIn } from '@/utils/hosted-sign-in';
import { PassflowProviderWrapper } from './app';

const PreferredMethodPage = () => {
  const { isSignedIn } = useAuth();
  const passflow = usePassflow();

  if (!isSignedIn) {
    return (
      <button type='button' onClick={() => void startHostedSignIn(passflow)}>
        Sign in
      </button>
    );
  }
  return <TwoFactorPreferredMethodForm />;
};

export const PreferredMethodApp = () => (
  <PassflowProviderWrapper>
    <PreferredMethodPage />
  </PassflowProviderWrapper>
);
