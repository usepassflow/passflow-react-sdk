import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin } from '../../email-verification.helpers';
import { region, rootGroupId, type TenantServer, tenantId, tenantServer } from '../../tenant-members.helpers';

let server: TenantServer;

usecase({
  id: 'tenant-members',
  title: "Manage a tenant's members",
  surface: 'sdk',
  family: 'account',
  description:
    'An owner invites someone to the tenant by email or with a link to send by hand, changes the role of a member and removes one. Removing asks first, and a role change signs the member out. A user of several tenants needs the tenantId prop.',
  summary: "An owner invites people, changes a member's role and removes a member on the members screen.",
  docsSection: 'Tenants',
  docs: 'https://docs.usepassflow.com/guides/tenants/invitations',
  config: {
    app: { origins: ['<app-origin>'] },
    props: { PassflowProvider: { signInRequired: false }, TenantMembersPage: {} },
    url: '<app>/tenant-members',
    account: 'signed in as an owner of one tenant, which has two more members and an open invitation',
  },
  mocksFrom: ['tenant-members.helpers.ts', 'bank-lock.helpers.ts'],
  mocks: async (page, config) => {
    server = await tenantServer(page);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the members page, already signed in',
      run: async (page) => {
        await page.goto(`${appOrigin}/tenant-members`);
        await expect(page.getByRole('heading', { name: 'Members', level: 1 })).toBeVisible();
        await expect(region(page).getByRole('list', { name: 'Members' })).toContainText('Grace Hopper');
        await expect(region(page).getByRole('list', { name: 'Open invitations' })).toContainText('new@example.test');
      },
    },
    {
      title: 'Invite someone by email',
      run: async (page) => {
        await region(page).getByRole('textbox', { name: 'Email (optional)' }).fill('ada@example.test');
        await region(page).getByRole('combobox', { name: 'Role' }).selectOption('admin');
        await region(page).getByRole('button', { name: 'Invite' }).click();
        await expect(region(page).getByRole('status')).toHaveText('Invitation sent to ada@example.test.');
        expect(server.writes.at(-1)).toEqual({
          route: 'POST /user/invite',
          body: { tenant: tenantId, email: 'ada@example.test', role: 'admin', send_to_email: true },
        });
      },
    },
    {
      title: 'Get a link for someone without an email',
      run: async (page) => {
        await region(page).getByRole('button', { name: 'Invite' }).click();
        await expect(region(page).getByText('Copy this link and send it to the person.')).toBeVisible();
        await expect(region(page).getByRole('button', { name: 'Copy link' })).toBeFocused();
      },
    },
    {
      title: 'Open the role change of a member',
      run: async (page) => {
        await region(page)
          .getByRole('button', { name: /^Change role sam@example.test/ })
          .click();
        await expect(region(page).getByRole('form')).toContainText('They will have to sign in again.');
      },
    },
    {
      title: 'Give the new role',
      run: async (page) => {
        await region(page).getByRole('combobox', { name: 'Role' }).selectOption('admin');
        await region(page).getByRole('button', { name: 'Change role' }).click();
        await expect(region(page).getByRole('status')).toHaveText('Role changed. They will have to sign in again.');
        expect(server.writes.at(-1)).toEqual({
          route: `POST /user/tenant/${tenantId}/group/${rootGroupId}/change`,
          body: { user_id: 'sam', roles: ['admin'] },
        });
      },
    },
    {
      title: 'Ask to remove a member',
      run: async (page) => {
        await region(page)
          .getByRole('button', { name: /^Remove Grace Hopper/ })
          .click();
        await expect(
          region(page).getByText('Remove Grace Hopper from Acme? They lose access at once. You can invite them again.'),
        ).toBeVisible();
      },
    },
    {
      title: 'Confirm the removal',
      run: async (page) => {
        await region(page).getByRole('button', { name: 'Remove' }).click();
        await expect(region(page).getByRole('status')).toHaveText('Member removed.');
        await expect(region(page).getByTestId('tenant-members-row-grace')).toHaveCount(0);
        expect(server.writes.at(-1)?.route).toBe(`DELETE /user/tenant/${tenantId}/user/grace`);
      },
    },
  ],
});
