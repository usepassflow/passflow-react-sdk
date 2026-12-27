import { describe, expect, it, vi } from 'vitest';
import type { TenantMembersViewState } from '@/components/ui';
import type { TenantMembersPhase, UseTenantMembersResult } from '@/hooks/use-tenant-members';
import {
  grace,
  guest,
  invitationFixture,
  me,
  owner,
  rootGroupId,
  sam,
  tenantFixture,
  userFixture,
} from '@/test/tenant-members-fixtures';
import { defaultInvitationUrl, invitationLinkOf, type TenantMembersScreenInput, tenantMembersScreen } from '../screen';

const members = (overrides: Partial<UseTenantMembersResult> = {}): UseTenantMembersResult => ({
  tenant: tenantFixture(),
  invitations: [invitationFixture()],
  hasMoreInvitations: false,
  phase: { kind: 'ready' },
  reload: vi.fn(),
  invite: vi.fn(),
  resend: vi.fn(),
  getLink: vi.fn(),
  askChangeRole: vi.fn(),
  changeRole: vi.fn(),
  askRemove: vi.fn(),
  askCancel: vi.fn(),
  confirm: vi.fn(),
  back: vi.fn(),
  ...overrides,
});
const screen = (overrides: Partial<UseTenantMembersResult> = {}, input: Partial<TenantMembersScreenInput> = {}) =>
  tenantMembersScreen({ members: members(overrides), userId: me, copyResult: null, onCopy: vi.fn(), ...input });
const inPhase = (phase: TenantMembersPhase, input?: Partial<TenantMembersScreenInput>) => screen({ phase }, input);

type ListState = Extract<TenantMembersViewState, { kind: 'members' }>;
const list = (state: TenantMembersViewState): ListState => {
  if (state.kind !== 'members') throw new Error(`Expected the lists, got ${state.kind}`);
  return state;
};
const actions = (state: TenantMembersViewState, name: string) =>
  [...list(state).members, ...list(state).invitations].find((row) => row.name === name)?.actions.map(({ label }) => label);

/** The same tenant, seen by an admin. */
const asAdmin = tenantFixture({
  users_in_groups: { [rootGroupId]: [userFixture(me, ['admin']), userFixture('boss', ['owner']), sam] },
});

describe('the members screen', () => {
  it('lists your own row first, then everyone by the shown name, whatever order the server sends', () => {
    const rows = [
      ['Olga Owner', `${owner.email} · owner · You`],
      ['Grace Hopper', `${grace.email} · admin`],
      [guest.email, 'In other groups only'],
      [sam.email, 'user, editor'],
    ];
    for (const inRoot of [
      [owner, grace, sam],
      [sam, grace, owner],
    ]) {
      const tenant = tenantFixture({ users_in_groups: { 'group-sales': [guest, sam], [rootGroupId]: inRoot } });
      expect(list(screen({ tenant })).members.map(({ name, detail }) => [name, detail])).toEqual(rows);
    }
  });

  it('names a member by the first of name, username, email, phone and id', () => {
    const named = (user: object) =>
      list(screen({ tenant: tenantFixture({ users_in_groups: { [rootGroupId]: [{ id: 'u1', ...user }] } }) })).members[0];
    expect(named({ username: 'ada', email: 'a@x.test' })).toMatchObject({ name: 'ada', detail: 'a@x.test · No role' });
    expect(named({ email: '', phone: '+15550100' })).toMatchObject({ name: '+15550100', detail: 'No role' });
    expect(named({ phone: '' })).toMatchObject({ name: 'u1' });
  });

  it('offers no action on your own row, and no role for someone in other groups only', () => {
    expect(actions(screen(), 'Olga Owner')).toEqual([]);
    expect(actions(screen(), 'Grace Hopper')).toEqual(['Change role', 'Remove']);
    expect(actions(screen(), guest.email ?? '')).toEqual(['Remove']);
  });

  it('lets only an owner act on an owner or give that role', () => {
    const admin = screen({ tenant: asAdmin });
    expect(actions(admin, 'boss@example.test')).toEqual([]);
    expect(list(admin).invite.roles).toEqual(['admin', 'user']);
    expect(list(screen()).invite.roles).toEqual(['owner', 'admin', 'user']);
  });

  it('hides Remove from an admin for an owner of any group', () => {
    const abroad = userFixture('abroad', ['owner']);
    const groups = { 'group-sales': [abroad, userFixture('sam', ['owner'])], 'group-late': [userFixture('abroad', ['user'])] };
    const seenBy = (role: string) =>
      screen({ tenant: tenantFixture({ users_in_groups: { ...groups, [rootGroupId]: [userFixture(me, [role]), sam] } }) });
    expect(actions(seenBy('admin'), 'abroad@example.test')).toEqual([]);
    expect(actions(seenBy('admin'), 'sam@example.test')).not.toContain('Remove');
    expect(actions(seenBy('owner'), 'abroad@example.test')).toEqual(['Remove']);
    expect(actions(seenBy('owner'), 'sam@example.test')).toEqual(['Change role', 'Remove']);
  });

  it('preselects the role user, else guest, else none', () => {
    const preselected = (...names: string[]) => {
      const roles = names.map((name) => ({ id: name, tenant_id: 't', name }));
      return list(screen({ tenant: tenantFixture({ roles }) })).invite;
    };
    expect(preselected('owner', 'admin', 'guest', 'user').role).toBe('user');
    expect(preselected('owner', 'admin', 'guest').role).toBe('guest');
    expect(preselected('owner', 'admin', 'editor')).toMatchObject({ role: '', rolePlaceholder: 'Choose a role' });
    expect(list(screen({ tenant: tenantFixture({ roles: undefined }) })).invite).toMatchObject({ roles: [], role: '' });
  });

  it('offers to resend only an invitation with an email', () => {
    const state = screen({
      invitations: [invitationFixture(), invitationFixture({ id: 'invite-2', email: '', role: 'admin' })],
    });
    expect(list(state).invitationsTitle).toBe('Open invitations');
    expect(actions(state, 'new@example.test')).toEqual(['Resend', 'Get link', 'Cancel']);
    expect(actions(state, 'Invitation link')).toEqual(['Get link', 'Cancel']);
    expect(list(state).invitations[1]?.detail).toMatch(/^admin · Expires .*2026/);
  });

  it('leaves out what the server refuses an admin on an invitation for an owner', () => {
    const invitations = [invitationFixture({ role: 'owner' })];
    expect(actions(screen({ tenant: asAdmin, invitations }), 'new@example.test')).toEqual(['Cancel']);
    expect(actions(screen({ invitations }), 'new@example.test')).toEqual(['Resend', 'Get link', 'Cancel']);
  });

  it('says which invitations the list leaves out', () => {
    expect(list(screen({ invitations: [] }))).toMatchObject({ invitationsTitle: 'No open invitations', invitationsNote: null });
    const newest =
      'Only the newest invitation for each email and the newest link are shown. Older ones work until they expire.';
    expect(list(screen()).invitationsNote).toBe(newest);
    const hundred = Array.from({ length: 100 }, (_, index) => invitationFixture({ id: `invite-${index}` }));
    expect(list(screen({ invitations: hundred })).invitationsNote).toBe(newest);
    expect(list(screen({ hasMoreInvitations: true })).invitationsNote).toBe(`${newest} There are more than this list shows.`);
  });

  it.each<[TenantMembersPhase, object]>([
    [{ kind: 'loading' }, { kind: 'loading', message: 'Loading…' }],
    [{ kind: 'refused' }, { kind: 'failed', message: "You can't manage the members here." }],
    [
      { kind: 'load_failed', failure: { id: 'x', message: 'Tenant not found.' } },
      { kind: 'failed', message: 'Tenant not found.', retry: { label: 'Try again' } },
    ],
    [{ kind: 'load_failed', failure: { id: null, message: null } }, { message: "We couldn't load the members." }],
    [
      { kind: 'confirm_remove', userId: 'grace', busy: true },
      {
        kind: 'confirm',
        message: 'Remove Grace Hopper from Acme? They lose access at once. You can invite them again.',
        confirmLabel: 'Remove',
        busy: true,
      },
    ],
    [
      { kind: 'confirm_cancel', invitationId: 'invite-1', busy: false },
      { kind: 'confirm', message: 'Cancel the invitation for new@example.test? Its link stops working.', busy: false },
    ],
    [
      { kind: 'change_role', userId: 'sam', busy: false },
      {
        kind: 'role',
        title: 'Change the role of sam@example.test',
        message: 'The new role replaces: user, editor. They will have to sign in again.',
        roles: ['owner', 'admin', 'user'],
      },
    ],
  ])('draws %j', (phase, expected) => {
    expect(inPhase(phase)).toMatchObject(expected);
  });

  it('starts a role change from the one role the member has, and from none with several or an unlisted one', () => {
    const from = (roles: string[]) => {
      const tenant = tenantFixture({ users_in_groups: { [rootGroupId]: [owner, userFixture('ada', roles)] } });
      return screen({ tenant, phase: { kind: 'change_role', userId: 'ada', busy: false } });
    };
    expect(from(['admin'])).toMatchObject({ role: 'admin', rolePlaceholder: 'Choose a role' });
    expect(from(['admin', 'user'])).toMatchObject({ role: '' });
    expect(from([])).toMatchObject({ role: '' });
    expect(from(['retired'])).toMatchObject({ role: '' });
  });

  it('counts the members in their heading', () => {
    expect(list(screen()).membersTitle).toBe('Members (4)');
  });

  it('offers a refused person nothing to press', () => {
    expect(inPhase({ kind: 'refused' })).not.toHaveProperty('retry');
  });

  it.each<[Extract<TenantMembersPhase, { kind: 'ready' }>, string | null, string | null]>([
    [{ kind: 'ready' }, null, null],
    [{ kind: 'ready', done: { kind: 'invited', email: 'a@x.test' } }, 'Invitation sent to a@x.test.', null],
    [
      { kind: 'ready', done: { kind: 'resent', email: 'a@x.test' } },
      'Invitation sent to a@x.test. The old link no longer works.',
      null,
    ],
    [{ kind: 'ready', done: { kind: 'role_changed' } }, 'Role changed. They will have to sign in again.', null],
    [{ kind: 'ready', done: { kind: 'removed' } }, 'Member removed.', null],
    [{ kind: 'ready', done: { kind: 'cancelled' } }, 'Invitation cancelled.', null],
    [{ kind: 'ready', done: { kind: 'held' } }, 'This change waits for approval.', null],
    [
      { kind: 'ready', failure: { id: 'x', message: 'The tenant must keep at least one owner.' } },
      null,
      'The tenant must keep at least one owner.',
    ],
    [{ kind: 'ready', failure: { id: null, message: null } }, null, 'Something went wrong. Try again.'],
  ])('after %j', (phase, note, error) => {
    expect(inPhase(phase)).toMatchObject({ kind: 'members', note, error, busy: false });
  });

  it('locks every action while one runs, and marks the one that does', () => {
    const inviting = list(inPhase({ kind: 'inviting' }));
    expect(inviting).toMatchObject({ busy: true, invite: { busy: true } });
    const resending = list(inPhase({ kind: 'resending', invitationId: 'invite-1' }));
    expect(resending).toMatchObject({ busy: true, invite: { busy: false } });
    expect(resending.invitations[0]?.actions.map(({ busy }) => Boolean(busy))).toEqual([true, false, false]);
  });

  it('shows the invitation link, and how the copy went for that answer only', () => {
    const answer = { link: 'https://auth.test/i?invite_token=a' };
    const phase: TenantMembersPhase = { kind: 'ready', done: { kind: 'link', answer } };
    const invitationUrl = 'https://app.test/invitation';
    const link = 'https://app.test/invitation?invite_token=a';
    const shown = (copyResult: TenantMembersScreenInput['copyResult']) =>
      list(inPhase(phase, { invitationUrl, copyResult })).link;
    expect(shown(null)).toMatchObject({ url: link, message: 'Copy this link and send it to the person.', status: null });
    expect(shown({ answer, ok: true })).toMatchObject({ status: 'Copied.', failed: false });
    expect(shown({ answer, ok: false })).toMatchObject({
      status: "We couldn't copy the link. Select it and copy it.",
      failed: true,
    });
    // The same link asked for again is not copied yet.
    expect(shown({ answer: { ...answer }, ok: true })).toMatchObject({ status: null });
  });
});

describe('the invitation link', () => {
  const server = 'https://auth.test/web/invitation?appId=1&invite_token=a%2Bb';

  it("is the server's own without an address of the app", () => {
    expect(invitationLinkOf({ link: server, token: 'a+b' })).toBe(server);
  });

  it.each([
    ['the answered token', { link: server, token: 'a+b' }],
    ['the token in the link', { link: server }],
  ])("opens the app's address with %s", (_, answer) => {
    expect(invitationLinkOf(answer, 'https://app.test/invitation')).toBe('https://app.test/invitation?invite_token=a%2Bb');
  });

  it.each([
    ['a query', 'https://app.test/invitation?org=7', 'https://app.test/invitation?org=7&invite_token=a%2Bb'],
    ['a fragment', 'https://app.test/invitation#top', 'https://app.test/invitation?invite_token=a%2Bb#top'],
    ['a hash route', 'https://app.test/#/invitation', 'https://app.test/#/invitation?invite_token=a%2Bb'],
    [
      'a query and a hash route with its own query',
      'https://app.test/?org=7#/invitation?lang=en',
      'https://app.test/?org=7#/invitation?lang=en&invite_token=a%2Bb',
    ],
    [
      'the prefix of the provider',
      defaultInvitationUrl({ pathPrefix: '/app' }, 'https://app.test') ?? '',
      'https://app.test/app/invitation?invite_token=a%2Bb',
    ],
  ])('keeps an address with %s working', (_, address, expected) => {
    expect(invitationLinkOf({ link: server, token: 'a+b' }, address)).toBe(expected);
  });

  it("takes a path of the app for one on this page's origin", () => {
    expect(invitationLinkOf({ link: server, token: 'a' }, '/invitation')).toBe(
      `${window.location.origin}/invitation?invite_token=a`,
    );
  });

  it("is the server's own, and names the prop in the console, when the address cannot be read", () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(invitationLinkOf({ link: server, token: 'a+b' }, 'https://')).toBe(server);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('invitationUrl'));
    logged.mockRestore();
  });

  it('stays as it is when it carries no token', () => {
    expect(invitationLinkOf({ link: 'https://auth.test/x' }, 'https://app.test/invitation')).toBe('https://auth.test/x');
  });

  it("opens the provider's own invitation screen where the provider shows the sign-in screens", () => {
    expect(defaultInvitationUrl({ pathPrefix: '/app' }, 'https://app.test')).toBe('https://app.test/app/invitation');
    expect(defaultInvitationUrl({ pathPrefix: '' }, 'https://app.test')).toBe('https://app.test/invitation');
    expect(defaultInvitationUrl(undefined, 'https://app.test')).toBeUndefined();
  });
});
