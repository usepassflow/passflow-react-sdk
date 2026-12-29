import type { PassflowSendPasswordResetEmailPayload } from '@passflow/core';
import { useCallback, useState } from 'react';
import {
  antiBotErrorMessageFrom,
  resetNotOfferedMessageFrom,
  serverFailureMessageFrom,
  serverMessageFor,
  withoutOwnRedirect,
} from '@/utils';
import { withFullRedirect } from '@/utils/redirect-url';
import { usePassflow } from './use-passflow';

export type UseForgotPasswordProps = () => {
  fetch: (payload: PassflowSendPasswordResetEmailPayload) => Promise<boolean>;
  isLoading: boolean;
  isError: boolean;
  error: string;
  reset: () => void;
};

export const useForgotPassword: UseForgotPasswordProps = () => {
  const passflow = usePassflow();
  const [isError, setIsError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const fetch = useCallback(
    async (payload: PassflowSendPasswordResetEmailPayload): Promise<boolean> => {
      try {
        setIsLoading(true);
        setIsError(false);
        setErrorMessage('');
        await passflow.sendPasswordResetEmail(
          passflow.hostedSession ? withoutOwnRedirect(payload, window.location.origin) : withFullRedirect(payload),
        );
        setIsLoading(false);
        return true;
      } catch (e) {
        setIsLoading(false);
        setIsError(true);
        setErrorMessage(
          resetNotOfferedMessageFrom(e) ??
            antiBotErrorMessageFrom(e) ??
            serverMessageFor(e) ??
            serverFailureMessageFrom(e) ??
            (e as Error).message,
        );
        return false;
      }
    },
    [passflow],
  );

  const reset = () => {
    setIsError(false);
    setErrorMessage('');
    setIsLoading(false);
  };

  return { fetch, isLoading, isError, error: errorMessage, reset } as const;
};
