import { useCallback } from 'react';
import { readParentRequest } from '@/utils/parent-request';
import { readParentChallengeIdFromURL } from '@/utils/url-params';
import { usePassflow } from './use-passflow';

/**
 * Returns a function that reads the sign-in request named in the page's URL once and, when the server says it is over,
 * reloads the page: it then opens on the screen that says so. `beforeReload` runs only when the page will reload. With
 * no request in the URL, or a server that does not name the reason, nothing happens.
 */
export const useReloadWhenRequestIsOver = () => {
  const { url } = usePassflow();
  return useCallback(
    async (beforeReload?: () => void): Promise<void> => {
      const parentChallengeId = readParentChallengeIdFromURL();
      if (!parentChallengeId) return;
      const { refusedId } = await readParentRequest(url, parentChallengeId);
      if (!refusedId) return;
      beforeReload?.();
      window.location.reload();
    },
    [url],
  );
};
