import { useEffect } from 'react';
import { useSearchSource } from '@/context';
import { withPromptLogin } from '@/utils';

/**
 * Writes `prompt=login` into the address while `isOwed`. What the page shows then lives in memory only: after a reload or
 * Back the form must show, not the end of an older live session.
 */
export const useFormOnReload = (isOwed: boolean): void => {
  const searchSource = useSearchSource();
  useEffect(() => {
    const search = searchSource.read();
    if (!isOwed || new URLSearchParams(search).get('prompt') === 'login') return;
    searchSource.write(withPromptLogin(search), { replace: true });
  }, [isOwed, searchSource]);
};
