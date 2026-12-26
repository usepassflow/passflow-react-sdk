import { useCallback, useContext } from 'react';
import { PassflowContext, useSearchSource } from '@/context';
import { leaveSearch } from '@/utils';
import { useNavigation } from './use-navigation';
import { usePassflow } from './use-passflow';

const withoutInvitation = (search: string): string => {
  const params = new URLSearchParams(search);
  params.delete('invite_token');
  return params.toString();
};

/**
 * Goes to the sign-in form after a step was left or lost. `search` is what the exit keeps on a page that does not judge
 * the hosted session. On one that does, the form gets `prompt=login`: without it an older live session would finish
 * the sign-in the person gave up, as somebody else. A second factor still owed is given up with it. `dropInvitation`, for
 * an invitation that was used already or refused, takes it out of the address and gives up the second factor on every page.
 * It also replaces the page in the history, so the browser's Back does not open that page with the invitation again.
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
      if (judgesSession || dropInvitation) passflow.twoFactor.clearPartialAuthState();
      if (!judgesSession) {
        navigate({
          to: signInPath,
          search: dropInvitation && search ? withoutInvitation(search) : search,
          replace: dropInvitation,
        });
        return;
      }
      clearLanding?.();
      if (issuedAddress) issuedAddress.current = undefined;
      const kept = leaveSearch(searchSource.read());
      navigate({
        to: signInPath,
        search: dropInvitation ? `?${withoutInvitation(kept)}` : kept,
        replace: dropInvitation,
      });
    },
    [passflow, judgesSession, clearLanding, issuedAddress, navigate, searchSource, signInPath],
  );
};
