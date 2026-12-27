import type { PassflowTenantResponse, PassflowUserWithRoles } from '@passflow/core';

/** The tenant's root group. Its roles say who may manage the tenant. */
export const rootGroupIdOf = (tenant: PassflowTenantResponse | null): string | undefined =>
  tenant?.groups?.find((group) => group.default)?.id;

export const rootMembersOf = (tenant: PassflowTenantResponse | null): PassflowUserWithRoles[] =>
  tenant?.users_in_groups?.[rootGroupIdOf(tenant) ?? ''] ?? [];

export const roleNamesOf = (member: PassflowUserWithRoles | undefined): string[] => Object.values(member?.roles ?? {});
