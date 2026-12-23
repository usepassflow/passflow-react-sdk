import { type InvitationToken, parseToken } from '@passflow/core';
import { undefinedOnCatch } from './undefined-on-catch';

export type InvitationAuthIntent = 'sign-in' | 'sign-up';

type InvitationAuthChrome = {
  title: string;
  subtitle: string;
};

const authAction = {
  'sign-in': {
    title: 'Sign in',
    next: "After you sign in, you'll continue to the invitation.",
  },
  'sign-up': {
    title: 'Create your account',
    // The sign-up carries the invitation, so no invitation page follows it.
    next: 'Creating your account accepts the invitation.',
  },
} as const;

export const getInvitationAuthChrome = (
  inviteToken: string | null | undefined,
  intent: InvitationAuthIntent,
): InvitationAuthChrome | null => {
  if (!inviteToken) return null;

  const invitation = undefinedOnCatch(parseToken)(inviteToken) as InvitationToken | undefined;
  const tenantName = invitation?.tenant_name?.trim();
  const inviterName = invitation?.inviter_name?.trim();
  const action = authAction[intent];

  return {
    title: tenantName ? `${action.title} to join ${tenantName}.` : `${action.title} to continue your invitation.`,
    subtitle: inviterName ? `${inviterName} invited you. ${action.next}` : action.next,
  };
};
