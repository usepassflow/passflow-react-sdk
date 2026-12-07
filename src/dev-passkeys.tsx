// Dev only (not in the package): an app's own page at /passkeys, with no PassflowFlow. Signed out it offers the
// hosted sign-in; signed in it drops in the SDK's passkey and security-key management, for the Playwright checks.
import { Passkey } from '@/components/passkey';
import { useAuth, usePassflow } from '@/hooks';
import { startHostedSignIn } from '@/utils/hosted-sign-in';
import { PassflowProviderWrapper } from './app';

const PasskeysPage = () => {
  const { isSignedIn } = useAuth();
  const passflow = usePassflow();

  if (!isSignedIn) {
    return (
      <button type='button' onClick={() => void startHostedSignIn(passflow)}>
        Sign in
      </button>
    );
  }
  return <Passkey relyingPartyId={window.location.hostname} />;
};

export const PasskeysApp = () => (
  <PassflowProviderWrapper>
    <PasskeysPage />
  </PassflowProviderWrapper>
);
