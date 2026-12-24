import { useCallback, useContext } from 'react';
import { PassflowContext, useSearchSource } from '@/context';
import { leaveSearch } from '@/utils';
import { useNavigation } from './use-navigation';
import { usePassflow } from './use-passflow';

/**
 * Goes to the sign-in form after a step was left or lost. `search` is what the exit keeps on a page that does not judge
 * the hosted session. On one that does, the form gets `prompt=login`: without it an older live session would finish
 * the sign-in the person gave up, as somebody else. A second factor still owed is given up with it, and an invitation
 * that was used already with `dropInvitation`.
 */
export const useLeaveStep = (signInPath: string) => {
  const passflow = usePassflow();
  const { navigate } = useNavigation();
  const searchSource = useSearchSource();
  const hosted = useContext(PassflowContext)?.hosted;
  const judgesSession = hosted?.pageSession !== undefined;
  const clearLanding = hosted?.clearLanding;
  const issuedAddress = hosted?.issuedAddress;

  return useCallback(
    (search?: string, { dropInvitation = false }: { dropInvitation?: boolean } = {}) => {
      if (!judgesSession) {
        navigate({ to: signInPath, search });
        return;
      }
      passflow.twoFactor.clearPartialAuthState();
      clearLanding?.();
      if (issuedAddress) issuedAddress.current = undefined;
      const kept = new URLSearchParams(leaveSearch(searchSource.read()));
      if (dropInvitation) kept.delete('invite_token');
      navigate({ to: signInPath, search: `?${kept}` });
    },
    [passflow, judgesSession, clearLanding, issuedAddress, navigate, searchSource, signInPath],
  );
};
