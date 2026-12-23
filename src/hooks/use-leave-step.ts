import { useCallback, useContext } from 'react';
import { PassflowContext, useSearchSource } from '@/context';
import { signInSearch, withPromptLogin } from '@/utils';
import { useNavigation } from './use-navigation';

/**
 * Goes to the sign-in form after a step was left or lost. `search` is what the exit keeps on a page that does not judge
 * the hosted session. On one that does, the form gets `prompt=login`: without it an older live session would finish
 * the sign-in the person gave up, as somebody else.
 */
export const useLeaveStep = (signInPath: string) => {
  const { navigate } = useNavigation();
  const searchSource = useSearchSource();
  const hosted = useContext(PassflowContext)?.hosted;
  const judgesSession = hosted?.pageSession !== undefined;
  const clearLanding = hosted?.clearLanding;
  const issuedAddress = hosted?.issuedAddress;

  return useCallback(
    (search?: string) => {
      if (!judgesSession) {
        navigate({ to: signInPath, search });
        return;
      }
      clearLanding?.();
      if (issuedAddress) issuedAddress.current = undefined;
      const kept = new URLSearchParams(signInSearch(searchSource.read()));
      kept.delete('error');
      kept.delete('message');
      navigate({ to: signInPath, search: withPromptLogin(kept.toString()) });
    },
    [judgesSession, clearLanding, issuedAddress, navigate, searchSource, signInPath],
  );
};
