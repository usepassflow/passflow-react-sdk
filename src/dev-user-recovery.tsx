// Dev only (not in the package): an admin page at /user-recovery with the SDK's UserRecovery for one user, for the
// Playwright checks in a real browser. The recovery routes are called on the demo's Passflow URL with a fixed admin
// token; the checks answer them with `page.route`.
import { UserRecovery } from '@/components/form';
import { createUserRecoveryClient } from '@/utils/user-recovery-client';
import { PassflowProviderWrapper, passflowConfig } from './app';

const client = createUserRecoveryClient({
  url: passflowConfig.url ?? window.location.origin,
  getAccessToken: () => 'admin-token',
});

export const UserRecoveryApp = () => (
  <PassflowProviderWrapper>
    <UserRecovery userId='user-1' appId='app-1' client={client} />
  </PassflowProviderWrapper>
);
