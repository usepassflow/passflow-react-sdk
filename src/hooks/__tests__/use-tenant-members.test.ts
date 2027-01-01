import { act, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePassflow } from '@/hooks/use-passflow';
import { useTenantMembers } from '@/hooks/use-tenant-members';
import { refusal } from '@/test/bank-lock-errors';
import { deferred } from '@/test/bank-lock-fixtures';
import { invitationFixture, refusedId, rootGroupId, tenantFixture, tenantId } from '@/test/tenant-members-fixtures';

vi.mock('@/hooks/use-passflow', () => ({ usePassflow: vi.fn() }));

const tenant = { getTenantDetails: vi.fn(), changeUserRoles: vi.fn(), deleteUserFromTenant: vi.fn() };
const invites = {
  getInvitations: vi.fn(),
  requestInviteLink: vi.fn(),
  deleteInvitation: vi.fn(),
  resendInvitation: vi.fn(),
  getInvitationLink: vi.fn(),
};
const client = { tenant, ...invites };
const held = { bank_lock_request: { id: 'request-1' } };
const ok = { status: 'ok' };

const ready = async () => {
  const { result } = renderHook(() => useTenantMembers(tenantId));
  await waitFor(() => expect(result.current.phase.kind).toBe('ready'));
  return result;
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(usePassflow).mockReturnValue(client as unknown as ReturnType<typeof usePassflow>);
  tenant.getTenantDetails.mockImplementation(async () => tenantFixture());
  invites.getInvitations.mockImplementation(async () => ({ invites: [invitationFixture()] }));
});

describe('useTenantMembers', () => {
  it('reads the tenant and its first 100 open invitations', async () => {
    const result = await ready();

    expect(result.current.tenant?.tenant_name).toBe('Acme');
    expect(result.current.invitations.map(({ id }) => id)).toEqual(['invite-1']);
    expect(tenant.getTenantDetails.mock.calls).toEqual([[tenantId]]);
    expect(invites.getInvitations.mock.calls).toEqual([[{ tenantID: tenantId, limit: 100 }]]);
  });

  it('tells when the server has more invitations than it sent', async () => {
    expect((await ready()).current.hasMoreInvitations).toBe(false);
    invites.getInvitations.mockResolvedValue({ invites: [invitationFixture()], nextPageSkip: 'next' });
    expect((await ready()).current.hasMoreInvitations).toBe(true);
  });

  it.each([
    ['a page with invitations', { invites: [invitationFixture()], nextPageSkip: '300' }, ['invite-1'], true],
    ['the last page, empty too', { invites: [] }, [], false],
  ])('reads on past empty pages to %s', async (_, last, ids, hasMore) => {
    invites.getInvitations
      .mockResolvedValueOnce({ invites: [], nextPageSkip: '100' })
      .mockResolvedValueOnce({ invites: null, nextPageSkip: '200' })
      .mockResolvedValueOnce(last);

    const result = await ready();

    expect(result.current.invitations.map(({ id }) => id)).toEqual(ids);
    expect(result.current.hasMoreInvitations).toBe(hasMore);
    const page = { tenantID: tenantId, limit: 100 };
    expect(invites.getInvitations.mock.calls).toEqual([[page], [{ ...page, skip: '100' }], [{ ...page, skip: '200' }]]);
  });

  it('reads no further page for the tenant shown before', async () => {
    const late = deferred<object>();
    invites.getInvitations.mockReturnValueOnce(late.promise);
    const { result, rerender } = renderHook(({ id }) => useTenantMembers(id), { initialProps: { id: 'tenant-0' } });
    rerender({ id: tenantId });
    await waitFor(() => expect(result.current.phase.kind).toBe('ready'));

    await act(async () => late.resolve({ invites: [], nextPageSkip: '100' }));

    expect(invites.getInvitations).toHaveBeenCalledTimes(2);
    expect(result.current.invitations.map(({ id }) => id)).toEqual(['invite-1']);
  });

  it('takes a null list of invitations for an empty one', async () => {
    invites.getInvitations.mockResolvedValue({ invites: null });
    expect((await ready()).current.invitations).toEqual([]);
  });

  it('is ready after a StrictMode mount', async () => {
    const { result } = renderHook(() => useTenantMembers(tenantId), { wrapper: StrictMode });
    await waitFor(() => expect(result.current.phase.kind).toBe('ready'));
  });

  it('tells a person who may not manage members by the id of the refusal', async () => {
    tenant.getTenantDetails.mockRejectedValue(refusal(refusedId, 403));
    const { result } = renderHook(() => useTenantMembers(tenantId));
    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'refused' }));
  });

  it("keeps the server's text of any other failed read, and reads again", async () => {
    tenant.getTenantDetails.mockRejectedValueOnce(refusal('error.other', 403));
    const { result } = renderHook(() => useTenantMembers(tenantId));
    await waitFor(() =>
      expect(result.current.phase).toEqual({
        kind: 'load_failed',
        failure: { id: 'error.other', message: 'Test refusal' },
      }),
    );

    act(() => result.current.reload());
    expect(result.current.phase).toEqual({ kind: 'loading' });
    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'ready' }));
  });

  it.each([
    ['an error that is not from the server', new TypeError('x is undefined'), null],
    ['a fault of the server', refusal('error.storage', 500), 'error.storage'],
    ['an answer without an error body', refusal('error.http.404', 404), 'error.http.404'],
    ['a session the server no longer takes', refusal('error.token.blocked', 401), 'error.token.blocked'],
    ['a request without an answer', refusal('error.service.unavailable', 0), 'error.service.unavailable'],
  ])('gives no text for %s', async (_, error, id) => {
    tenant.getTenantDetails.mockRejectedValue(error);
    const { result } = renderHook(() => useTenantMembers(tenantId));
    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'load_failed', failure: { id, message: null } }));
  });

  it('drops the late answer for the tenant shown before', async () => {
    const late = deferred<ReturnType<typeof tenantFixture>>();
    tenant.getTenantDetails.mockReturnValueOnce(late.promise);
    const { result, rerender } = renderHook(({ id }) => useTenantMembers(id), { initialProps: { id: 'tenant-0' } });
    rerender({ id: tenantId });
    await waitFor(() => expect(result.current.phase.kind).toBe('ready'));

    await act(async () => late.resolve(tenantFixture({ tenant_name: 'Old' })));

    expect(result.current.tenant?.tenant_name).toBe('Acme');
  });

  it('drops the late failure for the tenant shown before', async () => {
    const late = deferred<ReturnType<typeof tenantFixture>>();
    tenant.getTenantDetails.mockReturnValueOnce(late.promise.then(() => Promise.reject(refusal(refusedId, 403))));
    const { result, rerender } = renderHook(({ id }) => useTenantMembers(id), { initialProps: { id: 'tenant-0' } });
    rerender({ id: tenantId });
    await waitFor(() => expect(result.current.phase.kind).toBe('ready'));

    await act(async () => late.resolve(tenantFixture()));

    expect(result.current.phase).toEqual({ kind: 'ready' });
    expect(result.current.tenant?.tenant_name).toBe('Acme');
  });

  it.each(['answered', 'refused'])('drops an action on the tenant shown before that is %s late', async (how) => {
    const { result, rerender } = renderHook(({ id }) => useTenantMembers(id), { initialProps: { id: 'tenant-0' } });
    await waitFor(() => expect(result.current.phase.kind).toBe('ready'));
    const late = deferred<object>();
    invites.resendInvitation.mockReturnValueOnce(
      late.promise.then((answer) => (how === 'answered' ? answer : Promise.reject(refusal('error.other', 400)))),
    );
    act(() => void result.current.resend('invite-1'));
    rerender({ id: tenantId });
    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'ready' }));

    await act(async () => late.resolve(ok));

    expect(result.current.phase).toEqual({ kind: 'ready' });
    expect(tenant.getTenantDetails.mock.calls).toEqual([['tenant-0'], [tenantId]]);
  });

  describe('has empty lists', () => {
    const empty = { tenant: null, invitations: [], hasMoreInvitations: false };
    const listsOf = ({ tenant, invitations, hasMoreInvitations }: ReturnType<typeof useTenantMembers>) => ({
      tenant,
      invitations,
      hasMoreInvitations,
    });
    beforeEach(() => {
      invites.getInvitations.mockResolvedValue({ invites: [invitationFixture()], nextPageSkip: 'next' });
    });

    it.each([
      ['refused', refusal(refusedId, 403), 'refused'],
      ['failed', refusal('error.storage', 500), 'load_failed'],
    ])('from the first render of another tenant on, also when its read is %s', async (_, error, kind) => {
      const renders: { id: string; lists: object; phase: string }[] = [];
      const { result, rerender } = renderHook(
        ({ id }) => {
          const members = useTenantMembers(id);
          renders.push({ id, lists: listsOf(members), phase: members.phase.kind });
          return members;
        },
        { initialProps: { id: 'tenant-0' } },
      );
      await waitFor(() => expect(result.current.phase.kind).toBe('ready'));
      expect(result.current.hasMoreInvitations).toBe(true);
      tenant.getTenantDetails.mockRejectedValue(error);

      rerender({ id: tenantId });
      await waitFor(() => expect(result.current.phase.kind).toBe(kind));

      const after = renders.filter(({ id }) => id === tenantId);
      expect(after[0]?.phase).toBe('loading');
      for (const { lists } of after) expect(lists).toEqual(empty);
    });

    it('when a later read is refused', async () => {
      const result = await ready();
      invites.resendInvitation.mockResolvedValue(ok);
      tenant.getTenantDetails.mockRejectedValue(refusal(refusedId, 403));

      await act(() => result.current.resend('invite-1'));

      expect(result.current.phase).toEqual({ kind: 'refused' });
      expect(listsOf(result.current)).toEqual(empty);
    });
  });

  it('emails an invitation, locked while it runs, then reads the lists again', async () => {
    const result = await ready();
    const sent = deferred<object>();
    invites.requestInviteLink.mockReturnValueOnce(sent.promise);
    let inviting!: Promise<void>;
    act(() => {
      inviting = result.current.invite(' new@example.test ', 'admin');
    });
    expect(result.current.phase).toEqual({ kind: 'inviting' });

    await act(async () => {
      sent.resolve({ link: 'https://auth.test/invitation?invite_token=abc', token: 'abc' });
      await inviting;
    });

    expect(invites.requestInviteLink.mock.calls).toEqual([
      [{ tenant: tenantId, email: 'new@example.test', role: 'admin', send_to_email: true }],
    ]);
    expect(result.current.phase).toEqual({ kind: 'ready', done: { kind: 'invited', email: 'new@example.test' } });
    expect(tenant.getTenantDetails).toHaveBeenCalledTimes(2);
    expect(invites.getInvitations).toHaveBeenCalledTimes(2);
  });

  it('gives the link of an invitation without an email', async () => {
    const result = await ready();
    const answer = { link: 'https://auth.test/invitation?invite_token=abc', token: 'abc' };
    invites.requestInviteLink.mockResolvedValue(answer);

    await act(() => result.current.invite('', 'user'));

    expect(invites.requestInviteLink.mock.calls).toEqual([[{ tenant: tenantId, role: 'user', send_to_email: false }]]);
    expect(result.current.phase).toEqual({ kind: 'ready', done: { kind: 'link', answer } });
  });

  it('fails an invitation without an email whose answer has no link', async () => {
    const result = await ready();
    invites.requestInviteLink.mockResolvedValue({ id: 'inv-9' });

    await act(() => result.current.invite('', 'user'));

    expect(result.current.phase).toEqual({ kind: 'ready', failure: { id: null, message: null } });
  });

  it('needs no link in the answer to an emailed invitation', async () => {
    const result = await ready();
    invites.requestInviteLink.mockResolvedValue({ id: 'inv-9' });

    await act(() => result.current.invite('new@example.test', 'user'));

    expect(result.current.phase).toEqual({ kind: 'ready', done: { kind: 'invited', email: 'new@example.test' } });
  });

  it('gets the link of an open invitation by its id', async () => {
    const result = await ready();
    const answer = { link: 'https://auth.test/invitation?invite_token=abc' };
    invites.getInvitationLink.mockResolvedValue(answer);

    await act(() => result.current.getLink('invite-1'));

    expect(invites.getInvitationLink.mock.calls).toEqual([['invite-1']]);
    expect(result.current.phase).toEqual({ kind: 'ready', done: { kind: 'link', answer } });
  });

  it('resends an invitation by its id', async () => {
    const result = await ready();
    invites.resendInvitation.mockResolvedValue({ result: 'ok' });

    await act(() => result.current.resend('invite-1'));

    expect(invites.resendInvitation.mock.calls).toEqual([['invite-1']]);
    expect(result.current.phase).toEqual({ kind: 'ready', done: { kind: 'resent', email: 'new@example.test' } });
  });

  it('replaces the roles in the root group, by role name', async () => {
    const result = await ready();
    tenant.changeUserRoles.mockResolvedValue(ok);
    act(() => result.current.askChangeRole('sam'));
    expect(result.current.phase).toEqual({ kind: 'change_role', userId: 'sam', busy: false });

    await act(() => result.current.changeRole('admin'));

    expect(tenant.changeUserRoles.mock.calls).toEqual([[tenantId, rootGroupId, 'sam', ['admin']]]);
    expect(result.current.phase).toEqual({ kind: 'ready', done: { kind: 'role_changed' } });
  });

  it('sends nothing for the role the member already has: a change would sign them out', async () => {
    const result = await ready();
    act(() => result.current.askChangeRole('grace'));

    await act(() => result.current.changeRole('admin'));

    expect(tenant.changeUserRoles).not.toHaveBeenCalled();
    expect(result.current.phase).toEqual({ kind: 'ready' });
  });

  it('removes a member and cancels an invitation only after the confirmation', async () => {
    const result = await ready();
    tenant.deleteUserFromTenant.mockResolvedValue(ok);
    invites.deleteInvitation.mockResolvedValue(ok);

    act(() => result.current.askRemove('grace'));
    act(() => result.current.back());
    expect(result.current.phase).toEqual({ kind: 'ready' });
    expect(tenant.deleteUserFromTenant).not.toHaveBeenCalled();

    act(() => result.current.askRemove('grace'));
    await act(() => result.current.confirm());
    expect(tenant.deleteUserFromTenant.mock.calls).toEqual([[tenantId, 'grace']]);
    expect(result.current.phase).toEqual({ kind: 'ready', done: { kind: 'removed' } });

    act(() => result.current.askCancel('invite-1'));
    await act(() => result.current.confirm());
    expect(invites.deleteInvitation.mock.calls).toEqual([['invite-1']]);
    expect(result.current.phase).toEqual({ kind: 'ready', done: { kind: 'cancelled' } });
  });

  it.each(['invite', 'role', 'remove', 'cancel'] as const)('says that a held change waits: %s', async (action) => {
    const result = await ready();
    for (const call of [
      invites.requestInviteLink,
      tenant.changeUserRoles,
      tenant.deleteUserFromTenant,
      invites.deleteInvitation,
    ]) {
      call.mockResolvedValue(held);
    }

    if (action === 'invite') await act(() => result.current.invite('', 'user'));
    if (action === 'role') {
      act(() => result.current.askChangeRole('grace'));
      await act(() => result.current.changeRole('user'));
    }
    if (action === 'remove') {
      act(() => result.current.askRemove('grace'));
      await act(() => result.current.confirm());
    }
    if (action === 'cancel') {
      act(() => result.current.askCancel('invite-1'));
      await act(() => result.current.confirm());
    }

    expect(result.current.phase).toEqual({ kind: 'ready', done: { kind: 'held' } });
  });

  it("reads the lists again after a refused action and keeps the server's text", async () => {
    const result = await ready();
    tenant.deleteUserFromTenant.mockRejectedValue(refusal('error.last.owner', 400));
    act(() => result.current.askRemove('grace'));
    // A failure does not mean that nothing changed: here the list has a new invitation.
    invites.getInvitations.mockResolvedValue({ invites: [invitationFixture(), invitationFixture({ id: 'invite-2' })] });

    await act(() => result.current.confirm());

    expect(result.current.phase).toEqual({
      kind: 'ready',
      failure: { id: 'error.last.owner', message: 'Test refusal' },
    });
    expect(result.current.tenant?.tenant_name).toBe('Acme');
    expect(result.current.invitations.map(({ id }) => id)).toEqual(['invite-1', 'invite-2']);
  });
});
