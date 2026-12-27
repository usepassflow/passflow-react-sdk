import { twoFactorTryAgainMessage } from '@/utils/auth-error';

// The words of the members screen.

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export const tenantMembersTitle = 'Members';
export const tenantMembersLoadingMessage = 'Loading…';

export const tenantMembersWords = {
  refused: "You can't manage the members here.",
  loadFailed: "We couldn't load the members.",
  tryAgain: 'Try again',
  failed: twoFactorTryAgainMessage,
  noRole: 'No role',
  otherGroupsOnly: 'In other groups only',
  you: 'You',
  changeRole: 'Change role',
  remove: 'Remove',
  back: 'Back',
  invite: {
    title: 'Invite someone',
    emailLabel: 'Email (optional)',
    emailHint: 'Leave the email empty to get a link you can share.',
    submitLabel: 'Invite',
  },
  roleLabel: 'Role',
  chooseRole: 'Choose a role',
  openInvitations: 'Open invitations',
  noOpenInvitations: 'No open invitations',
  newestInvitations:
    'Only the newest invitation for each email and the newest link are shown. Older ones work until they expire.',
  moreInvitations: 'There are more than this list shows.',
  linkInvitation: 'Invitation link',
  resend: 'Resend',
  getLink: 'Get link',
  cancel: 'Cancel',
  cancelInvitation: 'Cancel invitation',
  copyThisLink: 'Copy this link and send it to the person.',
  copyLink: 'Copy link',
  copied: 'Copied.',
  copyFailed: "We couldn't copy the link. Select it and copy it.",
  roleChanged: 'Role changed. They will have to sign in again.',
  removed: 'Member removed.',
  cancelled: 'Invitation cancelled.',
  held: 'This change waits for approval.',
} as const;

export const invitationSentNote = (email: string): string => `Invitation sent to ${email}.`;
export const invitationResentNote = (email: string): string => `${invitationSentNote(email)} The old link no longer works.`;

export const removeMemberQuestion = (name: string, tenant: string): string =>
  `Remove ${name} from ${tenant}? They lose access at once. You can invite them again.`;
export const cancelInvitationQuestion = (email: string | undefined): string =>
  `Cancel ${email ? `the invitation for ${email}` : 'this invitation'}? Its link stops working.`;

export const membersListTitle = (count: number): string => `Members (${count})`;

export const changeRoleTitle = (name: string): string => `Change the role of ${name}`;
export const changeRoleMessage = (roles: readonly string[]): string =>
  `${roles.length > 0 ? `The new role replaces: ${roles.join(', ')}. ` : ''}They will have to sign in again.`;

/** One of the server's RFC 3339 times as "Expires Dec 31, 2026". A string that is no date gives nothing. */
export const invitationExpiresLabel = (time: string): string => {
  const date = new Date(time);
  return Number.isNaN(date.getTime()) ? '' : `Expires ${dateFormat.format(date)}`;
};

/** The line under a name: its parts, without the empty ones. */
export const detailLine = (parts: readonly (string | undefined)[]): string => parts.filter(Boolean).join(' · ');
