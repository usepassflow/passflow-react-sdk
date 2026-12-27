import type { InviteLinkResponse, PassflowUserWithRoles } from '@passflow/core';
import type { TenantMembersRow, TenantMembersViewState } from '@/components/ui';
import { type NavigationContextType, routes } from '@/context';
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
  /** How the last copy went, and of which link. */
  copyResult: { link: string; ok: boolean } | null;
  onCopy: (link: string) => void;
};

/** The server lets only an owner act on an owner or give this role. */
const OWNER = 'owner';
/** What the server gives by itself to someone invited without a role. */
const DEFAULT_ROLE = 'user';
const INVITATIONS_SHOWN = 100;

/** The invitation page of the sign-in screens the provider shows, or nothing when it shows none. */
export const defaultInvitationUrl = (
  gate: Pick<NonNullable<NavigationContextType['gate']>, 'pathPrefix'> | undefined,
  origin: string,
): string | undefined => gate && `${origin}${gate.pathPrefix}${routes.invitation.path}`;

/** The link to give the invited person: the token on the app's page, or the server's own link. */
export const invitationLinkOf = ({ link, token }: InviteLinkResponse, invitationUrl?: string): string => {
  if (!invitationUrl) return link;
  const inviteToken = token || new URLSearchParams(link.split('?')[1]).get('invite_token');
  return inviteToken ? `${invitationUrl}?invite_token=${encodeURIComponent(inviteToken)}` : link;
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
  const { members, userId, invitationUrl, copyResult } = input;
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
  const everyone = [...inRoot, ...elsewhere.values()];
  const isOwner = roleNamesOf(inRoot.find(({ id }) => id === userId)).includes(OWNER);
  const roles = (tenant.roles ?? []).map(({ name }) => name).filter((role) => isOwner || role !== OWNER);
  const defaultRole = roles.includes(DEFAULT_ROLE) ? DEFAULT_ROLE : (roles.find((role) => role !== OWNER) ?? '');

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
    const mayAct = !isYou && (isOwner || !isInRoot || !held.includes(OWNER));
    return {
      id,
      name,
      detail: detailLine([
        email === name ? '' : email,
        isInRoot ? held.join(', ') || words.noRole : words.otherGroupsOnly,
        isYou ? words.you : '',
      ]),
      actions: mayAct
        ? [
            ...(isInRoot && roles.length > 0 ? [{ label: words.changeRole, onClick: () => members.askChangeRole(id) }] : []),
            { label: words.remove, onClick: () => members.askRemove(id) },
          ]
        : [],
    };
  };

  const isRunning = (kind: 'resending' | 'getting_link', id: string): boolean =>
    phase.kind === kind && phase.invitationId === id;
  const done = phase.kind === 'ready' ? phase.done : undefined;
  const failure = phase.kind === 'ready' ? phase.failure : undefined;
  const link = done?.kind === 'link' ? invitationLinkOf(done.answer, invitationUrl) : null;
  const copy = copyResult?.link === link ? copyResult : null;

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
        ...(email ? [{ label: words.resend, busy: isRunning('resending', id), onClick: () => void members.resend(id) }] : []),
        { label: words.getLink, busy: isRunning('getting_link', id), onClick: () => void members.getLink(id) },
        { label: words.cancel, onClick: () => members.askCancel(id) },
      ],
    })),
    invitationsNote: invitations.length >= INVITATIONS_SHOWN ? words.firstInvitations : null,
    invite: {
      ...words.invite,
      roleLabel: words.roleLabel,
      roles,
      role: defaultRole,
      busy: phase.kind === 'inviting',
      onSubmit: (email, role) => void members.invite(email, role || undefined),
    },
    note: done ? noteOf(done) : null,
    error: failure ? (failure.message ?? words.failed) : null,
    link:
      link === null
        ? null
        : {
            message: words.copyThisLink,
            url: link,
            copyLabel: words.copyLink,
            status: copy && (copy.ok ? words.copied : words.copyFailed),
            failed: copy?.ok === false,
            onCopy: () => input.onCopy(link),
          },
  };
};
