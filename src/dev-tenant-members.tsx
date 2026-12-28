// Dev only (not in the package): an app's own pages with a tenant's members, for a signed-in user.
// /tenant-members?tenant_id= is the SDK's whole page; /tenant-members/in-page?tenant_id=&tenant_id= shows one list per
// tenant inside one page of the app. Without `tenant_id` the SDK takes the user's only tenant. `invitation_url` is passed on as the prop of that name.
import { TenantMembers, TenantMembersPage } from '@/components/form';
import { PassflowProviderWrapper } from './app';

const params = new URLSearchParams(window.location.search);
const tenantIds = params.getAll('tenant_id');
const invitationUrl = params.get('invitation_url') ?? undefined;

export const TenantMembersApp = () => (
  <PassflowProviderWrapper>
    {window.location.pathname.startsWith('/tenant-members/in-page') ? (
      <main>
        <h1>Team</h1>
        {tenantIds.length === 0 ? <TenantMembers invitationUrl={invitationUrl} /> : null}
        {tenantIds.map((id) => (
          <TenantMembers key={id} tenantId={id} title={`Members of ${id}`} invitationUrl={invitationUrl} />
        ))}
      </main>
    ) : (
      <TenantMembersPage tenantId={tenantIds[0]} invitationUrl={invitationUrl} />
    )}
  </PassflowProviderWrapper>
);
