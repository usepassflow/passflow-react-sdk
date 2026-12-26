import { useEffect } from 'react';
import { isChallengeAddress, readParentRequest } from '@/utils/parent-request';
import { readParentChallengeIdFromURL } from '@/utils/url-params';
import { usePassflow } from './use-passflow';

type ReloadOptions = {
  /** Aborted when the caller no longer wants the reload. */
  signal?: AbortSignal;
  /** Runs before the reload, only when the request is over. */
  leave?: () => void;
};

/**
 * Reads the sign-in request named in the address once and, when the server says it is over, reloads the page: it then
 * opens on the screen that says so. Nothing happens when the address names another request by then.
 */
export const reloadWhenRequestIsOver = async (url: string, { signal, leave }: ReloadOptions = {}): Promise<void> => {
  const parentChallengeId = readParentChallengeIdFromURL();
  if (!parentChallengeId) return;
  const { refusedId } = await readParentRequest(url, parentChallengeId);
  if (!refusedId || signal?.aborted || readParentChallengeIdFromURL() !== parentChallengeId) return;
  leave?.();
  // A reloaded challenge page would not show that screen. A router that navigates later ends on the sign-in form.
  if (!isChallengeAddress()) window.location.reload();
};

/** Does so once `isRefused` turns true, unless the component is gone before the answer. */
export const useReloadWhenRequestIsOver = (isRefused: boolean, leave?: () => void): void => {
  const { url } = usePassflow();
  useEffect(() => {
    if (!isRefused) return;
    const controller = new AbortController();
    void reloadWhenRequestIsOver(url, { signal: controller.signal, leave });
    return () => controller.abort();
  }, [isRefused]);
};
