// Dev only (not in the package): the OIDC consent page on /web/consent and the device verification page on /device, as
// the server mounts them, for a manual run in a real browser. Both call the server by relative paths (/oidc/...), so the
// page must be served from the server's origin or through the dev proxy in vite.config.ts (PASSFLOW_PROXY_URL).
import { ConsentFlow, DeviceVerifyFlow } from '@/components/flow';
import { PassflowProvider } from './components/provider';

const params = new URLSearchParams(window.location.search);

/** The consent page needs no provider: it is standalone by design. */
export const ConsentApp = () => <ConsentFlow />;

/** The device page calls usePassflow; with the origin as its URL, the provider's calls go through the same proxy. */
export const DeviceApp = () => (
  <PassflowProvider
    appId={params.get('appid') || params.get('app_id') || undefined}
    url={process.env.PASSFLOW_URL || window.location.origin}
  >
    <DeviceVerifyFlow />
  </PassflowProvider>
);
