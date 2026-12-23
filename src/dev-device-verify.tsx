// Dev only (not in the package): the device verification page as the hosted login app mounts it on /oidc/device, for the
// Playwright checks in a real browser. It calls the server by relative paths. Keep it in step with login-app/src/App.tsx
// in the server repo: inside the provider, with the sign-in scopes, no hand-off and no device key. The tab-scoped token
// storage and the anti-bot worker URL of that app are left out.
import { DeviceVerifyFlow } from '@/components/flow';
import { PassflowProvider } from './components/provider';

const params = new URLSearchParams(window.location.search);

export const DeviceVerifyApp = () => (
  <PassflowProvider
    url={window.location.origin}
    appId={params.get('appid') || params.get('app_id') || undefined}
    scopes={['openid', 'profile', 'id', 'offline']}
  >
    <DeviceVerifyFlow />
  </PassflowProvider>
);
