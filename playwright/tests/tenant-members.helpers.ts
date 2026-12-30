import type { Invitation } from '@passflow/core';
import type { Page } from '@playwright/test';
import { invitationFixture, me, refusedId, rootGroupId, tenantFixture, tenantId } from '../../src/test/tenant-members-fixtures';
import { bankLockApi } from './bank-lock.helpers';
import { appOrigin } from './email-verification.helpers';
import { corsHeaders } from './enrollment-contract.helpers';
import { type Answer, err } from './push-runtime.helpers';

export const membersUrl = `${appOrigin}/tenant-members?tenant_id=${tenantId}`;
export const region = (page: Page, name = 'Members') => page.getByRole('region', { name, exact: true });

const copyOf = <T>(value: T): T => structuredClone(value);
/** The hosted login's invitation page, as the server builds the link. */
export const serverLink = (token: string) => `https://auth.example.test/web/invitation?appId=test_app_id&invite_token=${token}`;

export type TenantServer = Awaited<ReturnType<typeof tenantServer>>;

/**
 * A signed-in user, and the tenant routes of the server for each of `tenants`. It keeps the members and invitations, so
 * a read after a change shows the change. `answers` replaces the answer of a route, such as
 * `DELETE /user/tenant/tenant-1/user/grace`, and then nothing changes.
 */
export async function tenantServer(
  page: Page,
  {
    tenants = [tenantFixture()],
    invitations = [invitationFixture()],
    answers = {},
  }: {
    tenants?: ReturnType<typeof tenantFixture>[];
    invitations?: Invitation[];
    answers?: Record<string, Answer | (() => Promise<Answer>)>;
  } = {},
) {
  // The tenants of the user, as the server writes them into a token.
  const claim = tenants.map(({ tenant_id, tenant_name }) => ({ id: tenant_id, name: tenant_name, roles: ['owner'], groups: [] }));
  await bankLockApi(page, {}, { tenants: claim });
  const all = copyOf(tenants);
  let open = copyOf(invitations);
  const writes: { route: string; body: unknown }[] = [];

  const answer = (method: string, path: string, body: Record<string, unknown>): Answer => {
    const [, , area, id, part, partId, action] = path.split('/');
    if (area === 'invite') {
      if (!id) {
        const token = `token-${open.length + 1}`;
        open.push(
          invitationFixture({
            id: `invite-${open.length + 1}`,
            email: String(body.email ?? ''),
            role: String(body.role),
            tenant: String(body.tenant),
          }),
        );
        return { json: { link: serverLink(token), token } };
      }
      if (part === 'link') return { json: { link: serverLink(`token-of-${id}`) } };
      if (part === 'resend') return { json: { result: 'ok' } };
      open = open.filter((invitation) => invitation.id !== id);
      return { json: { status: 'ok' } };
    }
    const tenant = all.find((one) => one.tenant_id === id);
    if (!tenant) return err(403, refusedId);
    if (method === 'GET' && !part) return { json: tenant };
    if (part === 'invitations') return { json: { invites: open.filter((invitation) => invitation.tenant === id) } };
    const groups = tenant.users_in_groups ?? {};
    if (part === 'user') {
      for (const [group, users] of Object.entries(groups)) groups[group] = users.filter((user) => user.id !== partId);
    }
    if (part === 'group' && action === 'change') {
      const member = groups[partId ?? '']?.find((user) => user.id === body.user_id);
      if (member) member.roles = Object.fromEntries((body.roles as string[]).map((role) => [`role-${role}`, role]));
    }
    return { json: { status: 'ok' } };
  };

  await page.route(
    (url) => /^\/user\/(tenant|invite)(\/|$)/.test(url.pathname),
    async (route) => {
      const request = route.request();
      const headers = {
        ...corsHeaders,
        // The page can be another app's.
        'access-control-allow-origin': request.headers().origin ?? appOrigin,
        'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
        'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
      };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const path = new URL(request.url()).pathname;
      const key = `${request.method()} ${path}`;
      const body = request.method() === 'POST' ? request.postDataJSON() : null;
      if (request.method() !== 'GET') writes.push({ route: key, body });
      const own = answers[key];
      const reply = own ? (typeof own === 'function' ? await own() : own) : answer(request.method(), path, body ?? {});
      await route.fulfill({ ...reply, headers: { ...headers, ...reply.headers } });
    },
  );
  return { writes };
}

export { me, rootGroupId, tenantId };
