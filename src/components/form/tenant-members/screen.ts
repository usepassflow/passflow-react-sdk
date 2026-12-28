import type { InviteLinkResponse, PassflowUserWithRoles } from '@passflow/core';
import type { TenantMembersRow, TenantMembersViewState } from '@/components/ui';
import type { NavigationContextType } from '@/context';
import type { TenantMembersDone, UseTenantMembersResult } from '@/hooks/use-tenant-members';
import { roleNamesOf, rootMembersOf } from '@/utils/tenant-members';
import {
  cancelInvitationQuestion,
  changeRoleMessage,
  changeRoleTitle,
  detailLine,
  invitationExpiresLabel,
  invitationResentNote,
  invitationSentNote,
  membersListTitle,
  removeMemberQuestion,
  tenantMembersLoadingMessage,
  tenantMembersWords as words,
} from './labels';

export type TenantMembersScreenInput = {
  members: UseTenantMembersResult;
  /** The signed-in user's id. */
  userId: string | undefined;
  /** The app's own invitation page. Without it the server's link is shown as it is. */
  invitationUrl?: string;
  /** Where the invited person ends. */
  invitationCallback?: string;
  /** How the last copy went, and of which answer: the same link asked for again is a new answer, not copied yet. */
  copyResult: { answer: InviteLinkResponse; ok: boolean } | null;
  onCopy: (link: string, answer: InviteLinkResponse) => void;
};

/** The server lets only an owner act on an owner or give this role. */
const OWNER = 'owner';
/** Safe to preselect, the first on offer. The server prefers the same two for someone invited without a role. */
const DEFAULT_ROLES = ['user', 'guest'];

/** The app's invitation screen, or nothing when invitations open the hosted page or a page the provider does not know. */
export const defaultInvitationUrl = (
  gate: Pick<NonNullable<NavigationContextType['gate']>, 'invitationPath'> | undefined,
  origin: string,
): string | undefined => (gate?.invitationPath ? origin + gate.invitationPath : undefined);

const withInviteToken = (address: string, token: string): string => {
  const url = new URL(address, window.location.href);
  // An app with a hash router reads the query inside the hash.
  const [route = '', query] = url.hash.split('?');
  const params = route.startsWith('#/') ? new URLSearchParams(query) : url.searchParams;
  params.set('invite_token', token);
  if (route.startsWith('#/')) url.hash = `${route}?${params}`;
  return url.href;
};

/** The link to give the invited person: the token on the app's page, or the server's own link. */
export const invitationLinkOf = ({ link, token }: InviteLinkResponse, invitationUrl?: string): string => {
  if (!invitationUrl) return link;
  const inviteToken = token || new URLSearchParams(link.split('?')[1]).get('invite_token');
  if (!inviteToken) return link;
  try {
    return withInviteToken(invitationUrl, inviteToken);
  } catch {
    console.error(`TenantMembers: invitationUrl is not an address: "${invitationUrl}". The link is the server's own.`);
    return link;
  }
};

const nameOf = (member: PassflowUserWithRoles | undefined): string => {
  if (!member) return '';
  const fullName = [member.given_name, member.family_name].filter(Boolean).join(' ');
  return fullName || member.username || member.email || member.phone || member.id;
};

const noteOf = (done: TenantMembersDone): string | null => {
  switch (done.kind) {
    case 'invited':
      return invitationSentNote(done.email);
    case 'resent':
      return invitationResentNote(done.email);
    case 'role_changed':
      return words.roleChanged;
    case 'removed':
      return words.removed;
    case 'cancelled':
      return words.cancelled;
    case 'held':
      return words.held;
    case 'link':
      return null;
  }
};

/** What the members screen draws for the hook's phase. Controls the server would refuse are left out. */
export const tenantMembersScreen = (input: TenantMembersScreenInput): TenantMembersViewState => {
  const { members, userId, invitationUrl, invitationCallback, copyResult } = input;
  const { tenant, invitations, phase } = members;

  if (phase.kind === 'refused') return { kind: 'failed', message: words.refused };
  if (phase.kind === 'load_failed') {
    return {
      kind: 'failed',
      message: phase.failure.message ?? words.loadFailed,
      retry: { label: words.tryAgain, onClick: members.reload },
    };
  }
  if (phase.kind === 'loading' || tenant === null) return { kind: 'loading', message: tenantMembersLoadingMessage };

  const inRoot = rootMembersOf(tenant);
  const rootIds = new Set(inRoot.map(({ id }) => id));
  const elsewhere = new Map(
    Object.values(tenant.users_in_groups ?? {})
      .flat()
      .filter(({ id }) => !rootIds.has(id))
      .map((member) => [member.id, member]),
  );
  // The server's order changes from answer to answer.
  const everyone = [...inRoot, ...elsewhere.values()].sort(
    (a, b) =>
      Number(b.id === userId) - Number(a.id === userId) || nameOf(a).localeCompare(nameOf(b)) || a.id.localeCompare(b.id),
  );
  // The server looks at every group before it removes someone, and at the root group alone before it changes a role there.
  const ownerIds = new Set(
    Object.values(tenant.users_in_groups ?? {})
      .flat()
      .filter((member) => roleNamesOf(member).includes(OWNER))
      .map(({ id }) => id),
  );
  const isOwner = roleNamesOf(inRoot.find(({ id }) => id === userId)).includes(OWNER);
  const roles = (tenant.roles ?? []).map(({ name }) => name).filter((role) => isOwner || role !== OWNER);
  const defaultRole = DEFAULT_ROLES.find((role) => roles.includes(role)) ?? '';

  const answers = { cancelLabel: words.back, onConfirm: () => void members.confirm(), onCancel: members.back };

  switch (phase.kind) {
    case 'change_role': {
      const member = inRoot.find(({ id }) => id === phase.userId);
      const current = roleNamesOf(member);
      return {
        kind: 'role',
        title: changeRoleTitle(nameOf(member)),
        message: changeRoleMessage(current),
        roleLabel: words.roleLabel,
        roles,
        role: current.length === 1 ? (roles.find((role) => role === current[0]) ?? '') : '',
        rolePlaceholder: words.chooseRole,
        confirmLabel: words.changeRole,
        cancelLabel: words.back,
        busy: phase.busy,
        onConfirm: (role) => void members.changeRole(role),
        onCancel: members.back,
      };
    }
    case 'confirm_remove':
      return {
        kind: 'confirm',
        message: removeMemberQuestion(nameOf(everyone.find(({ id }) => id === phase.userId)), tenant.tenant_name),
        confirmLabel: words.remove,
        ...answers,
        busy: phase.busy,
      };
    case 'confirm_cancel':
      return {
        kind: 'confirm',
        message: cancelInvitationQuestion(invitations.find(({ id }) => id === phase.invitationId)?.email),
        confirmLabel: words.cancelInvitation,
        ...answers,
        busy: phase.busy,
      };
  }

  const memberRow = (member: PassflowUserWithRoles): TenantMembersRow => {
    const { id, email } = member;
    const name = nameOf(member);
    const isInRoot = rootIds.has(id);
    const held = roleNamesOf(member);
    const isYou = id === userId;
    const mayChangeRole = !isYou && isInRoot && roles.length > 0 && (isOwner || !held.includes(OWNER));
    const mayRemove = !isYou && (isOwner || !ownerIds.has(id));
    return {
      id,
      name,
      detail: detailLine([
        email === name ? '' : email,
        isInRoot ? held.join(', ') || words.noRole : words.otherGroupsOnly,
        isYou ? words.you : '',
      ]),
      actions: [
        ...(mayChangeRole ? [{ label: words.changeRole, onClick: () => members.askChangeRole(id) }] : []),
        ...(mayRemove ? [{ label: words.remove, onClick: () => members.askRemove(id) }] : []),
      ],
    };
  };

  const isRunning = (kind: 'resending' | 'getting_link', id: string): boolean =>
    phase.kind === kind && phase.invitationId === id;
  const done = phase.kind === 'ready' ? phase.done : undefined;
  const failure = phase.kind === 'ready' ? phase.failure : undefined;
  const answer = done?.kind === 'link' ? done.answer : null;
  const link = answer && invitationLinkOf(answer, invitationUrl);
  const copy = copyResult?.answer === answer ? copyResult : null;

  return {
    kind: 'members',
    busy: phase.kind !== 'ready',
    membersTitle: membersListTitle(everyone.length),
    members: everyone.map(memberRow),
    invitationsTitle: invitations.length > 0 ? words.openInvitations : words.noOpenInvitations,
    invitations: invitations.map(({ id, email, role, expires_at }) => ({
      id,
      name: email || words.linkInvitation,
      detail: detailLine([role, invitationExpiresLabel(expires_at)]),
      actions: [
        ...(email && (isOwner || role !== OWNER)
          ? [{ label: words.resend, busy: isRunning('resending', id), onClick: () => void members.resend(id) }]
          : []),
        ...(isOwner || role !== OWNER
          ? [{ label: words.getLink, busy: isRunning('getting_link', id), onClick: () => void members.getLink(id) }]
          : []),
        { label: words.cancel, onClick: () => members.askCancel(id) },
      ],
    })),
    invitationsNote:
      invitations.length > 0
        ? [words.newestInvitations, ...(members.hasMoreInvitations ? [words.moreInvitations] : [])].join(' ')
        : null,
    invite: {
      ...words.invite,
      roleLabel: words.roleLabel,
      roles,
      role: defaultRole,
      rolePlaceholder: words.chooseRole,
      busy: phase.kind === 'inviting',
      onSubmit: (email, role) => void members.invite(email, role || undefined, invitationCallback),
    },
    note: done ? noteOf(done) : null,
    error: failure ? (failure.message ?? words.failed) : null,
    link:
      answer === null || link === null
        ? null
        : {
            message: words.copyThisLink,
            url: link,
            copyLabel: words.copyLink,
            status: copy && (copy.ok ? words.copied : words.copyFailed),
            failed: copy?.ok === false,
            onCopy: () => input.onCopy(link, answer),
          },
  };
};
