// Dev only (not in the package): the plain demo at /google-redirect with `googleNative={false}`, as a page whose origin
// is not on the Google client's authorised JavaScript origins mounts it. Every Google click redirects, even where the
// browser's picker would work.
import { PassflowFlow } from '@/components/flow';
import { PassflowProvider } from '@/components/provider';
import { passflowConfig } from './app';

export const GoogleRedirectApp = () => (
  <PassflowProvider url={passflowConfig.url} appId={passflowConfig.appId} router='react-router' googleNative={false}>
    <PassflowFlow pathPrefix='/google-redirect' />
  </PassflowProvider>
);
