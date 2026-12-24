import type { LogOutOptions } from '@passflow/core';
import { useCallback, useState } from 'react';
import { setupErrorMessageFrom } from '@/utils/auth-error';
import { usePassflow } from './use-passflow';

export type UseLogoutProps = () => {
  /** After a hosted sign-in core leaves the page once signed out, so code after `await fetch()` may not run. */
  fetch: (options?: LogOutOptions) => Promise<boolean>;
  isLoading: boolean;
  isError: boolean;
  error: string;
};

export const useLogout: UseLogoutProps = () => {
  const passflow = usePassflow();
  const [errorMessage, setErrorMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const fetch = useCallback(
    async (options?: LogOutOptions): Promise<boolean> => {
      setIsLoading(true);
      setIsError(false);
      setErrorMessage('');
      try {
        await passflow.logOut(options);
        return true;
      } catch (e) {
        setIsError(true);
        setErrorMessage(setupErrorMessageFrom(e) ?? (e as Error).message);
        return false;
      } finally {
        setIsLoading(false);
      }
    },
    [passflow],
  );

  return { fetch, isLoading, isError, error: errorMessage } as const;
};
