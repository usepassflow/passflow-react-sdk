// Dev only (not in the package): an app's own page at /trusted-devices, with no PassflowFlow. Signed out it offers the
// hosted sign-in; signed in it drops in the SDK's trusted-device list, for the Playwright checks in a real browser.
import { TrustedDevices } from '@/components/form';
import { useAuth, usePassflow } from '@/hooks';
import { startHostedSignIn } from '@/utils/hosted-sign-in';
import { PassflowProviderWrapper } from './app';

const TrustedDevicesPage = () => {
  const { isSignedIn } = useAuth();
  const passflow = usePassflow();

  if (!isSignedIn) {
    return (
      <button type='button' onClick={() => void startHostedSignIn(passflow)}>
        Sign in
      </button>
    );
  }
  return <TrustedDevices />;
};

export const TrustedDevicesApp = () => (
  <PassflowProviderWrapper>
    <TrustedDevicesPage />
  </PassflowProviderWrapper>
);
