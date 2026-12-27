import type { Invitation, PassflowTenantResponse, PassflowUserWithRoles } from '@passflow/core';

export const tenantId = 'tenant-1';
export const rootGroupId = 'group-root';
export const refusedId = 'error.storage.tenant.user.has.no.permission';

export const userFixture = (
  id: string,
  roles: string[],
  overrides: Partial<PassflowUserWithRoles> = {},
): PassflowUserWithRoles => ({
  id,
  email: `${id}@example.test`,
  phone: '',
  roles: Object.fromEntries(roles.map((role) => [`role-${role}`, role])),
  ...overrides,
});

/** The signed-in user of the demo: the `sub` of the test tokens. */
export const me = 'email-code-test-user';
export const owner = userFixture(me, ['owner'], { given_name: 'Olga', family_name: 'Owner' });
export const grace = userFixture('grace', ['admin'], { given_name: 'Grace', family_name: 'Hopper' });
export const sam = userFixture('sam', ['user', 'editor']);
export const guest = userFixture('guest', []);

export const tenantFixture = (overrides: Partial<PassflowTenantResponse> = {}): PassflowTenantResponse => ({
  tenant_id: tenantId,
  tenant_name: 'Acme',
  groups: [
    { id: 'group-sales', name: 'Sales', updated_at: '', created_at: '' },
    { id: rootGroupId, name: 'root', default: true, updated_at: '', created_at: '' },
  ],
  roles: ['owner', 'admin', 'user'].map((name) => ({ id: `role-${name}`, tenant_id: tenantId, name })),
  users_in_groups: { 'group-sales': [guest, sam], [rootGroupId]: [owner, grace, sam] },
  ...overrides,
});

export const invitationFixture = (overrides: Partial<Invitation> = {}): Invitation => ({
  id: 'invite-1',
  app_id: 'test_app_id',
  inviter_id: me,
  inviter_name: 'Olga Owner',
  token: '',
  email: 'new@example.test',
  role: 'user',
  tenant: tenantId,
  created_at: '2026-12-01T10:00:00Z',
  expires_at: '2026-12-31T10:00:00Z',
  ...overrides,
});
