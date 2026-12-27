// Dev only (not in the package): the OIDC consent page on /web/consent and the device verification page on /oidc/device,
// as the hosted login app mounts them, for the Playwright checks and for a manual run in a real browser. Both call the
// server by relative paths (/oidc/...), so a manual run must be served from the server's origin or through the dev proxy
// in vite.config.ts (PASSFLOW_PROXY_URL). The proxy sends /oidc/* to the server, so open the device page on /device there.
// Keep it in step with login-app/src/App.tsx in the server repo; its tab-scoped token storage and anti-bot worker URL are
// left out.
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
    scopes={['openid', 'profile', 'id', 'offline']}
    signInRequired={false}
  >
    <DeviceVerifyFlow />
  </PassflowProvider>
);
