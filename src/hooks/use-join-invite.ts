import type { PassflowAuthorizationResponse } from '@passflow/core';
import { useCallback, useState } from 'react';
import { invitationJoinErrorFrom } from '@/utils';
import {
  invitationLinkErrorMessage,
  inviteEmailUnverifiedErrorId,
  inviteWithoutInviterErrorId,
  isBrokenInvitation,
  serverErrorIdFrom,
  serverErrorStatusFrom,
} from '@/utils/auth-error';
import { lacksSession } from '@/utils/lacks-session';
import { isUpgradeFailure } from '@/utils/upgrade-failure';
import { membershipChanged } from './use-membership';
import { usePassflow } from './use-passflow';

/** With a hosted session a refused join says why in the server's own words, which the server localizes; an unverified email and an unreadable invitation get the SDK's. */
const refusalFrom = (error: unknown): string => {
  const id = serverErrorIdFrom(error);
  // This page has the Switch account button, and the server cannot know it.
  if (id === inviteEmailUnverifiedErrorId) return '';
  const status = serverErrorStatusFrom(error);
  // The only token the server reads here is the invitation.
  const isUnusable = isBrokenInvitation(id, true) || id === inviteWithoutInviterErrorId;
  if (status === 400 && isUnusable) return invitationLinkErrorMessage;
  return status === 400 || status === 403 ? (error as Error).message.trim() : '';
};

export type UseJoinInviteProps = () => {
  /**
   * Joins the tenant. Resolves the join's answer: the session, or an emailed-code step the caller asks the code for.
   * Resolves `null` on a failure, shown in `error`.
   */
  fetch: (token: string) => Promise<PassflowAuthorizationResponse | null>;
  isLoading: boolean;
  isError: boolean;
  error: string;
};

export const useJoinInvite: UseJoinInviteProps = () => {
  const passflow = usePassflow();
  const [errorMessage, setErrorMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const fetch = useCallback(
    async (token: string): Promise<PassflowAuthorizationResponse | null> => {
      setIsLoading(true);
      setIsError(false);
      setErrorMessage('');

      try {
        const answer = await passflow.joinInvitation(token);
        if (lacksSession(passflow, answer)) throw new Error('The answer carries no session');
        // Core stores the join's tokens but emits no event: mounted useMembership hooks read the membership again.
        membershipChanged(passflow);
        return answer;
      } catch (error) {
        if (isUpgradeFailure(error, passflow.hostedSession !== undefined)) return null;
        console.error('[passflow] accepting invitation failed', error);
        setIsError(true);
        setErrorMessage((passflow.hostedSession && refusalFrom(error)) || invitationJoinErrorFrom(error));
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [passflow],
  );

  return { fetch, isLoading, isError, error: errorMessage } as const;
};
