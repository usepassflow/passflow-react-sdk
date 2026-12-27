// Dev only (not in the package): the plain demo in the two Google sign-in modes that are not the default. /google-redirect
// is a page whose origin is not on the Google client's authorised JavaScript origins: every Google click redirects, even
// where the browser's picker would work. /google-native-then-redirect redirects once a click's picker gave no token.
import { PassflowFlow } from '@/components/flow';
import { PassflowProvider } from '@/components/provider';
import { passflowConfig } from './app';

export const GoogleRedirectApp = () => {
  const mode = window.location.pathname.startsWith('/google-redirect') ? 'redirect' : 'native-then-redirect';
  return (
    <PassflowProvider
      url={passflowConfig.url}
      appId={passflowConfig.appId}
      router='react-router'
      federatedSignInMode={mode}
      signInRequired={false}
    >
      <PassflowFlow pathPrefix={`/google-${mode}`} />
    </PassflowProvider>
  );
};
