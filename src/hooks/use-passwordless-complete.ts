import type {
  PassflowAuthOptions,
  PassflowPasswordlessSignInCompletePayload,
  PassflowValidationResponse,
} from '@passflow/core';
import { useCallback, useRef, useState } from 'react';
import { passwordlessCompleteErrorMessage, readEmailVerificationStep } from '@/utils';
import { lacksSession } from '@/utils/lacks-session';
import { usePassflow } from './use-passflow';

export type UsePasswordlessCompleteProps = () => {
  /** `options` is passed to core as the request's last argument. */
  fetch: (
    payload: PassflowPasswordlessSignInCompletePayload,
    options?: PassflowAuthOptions,
  ) => Promise<PassflowValidationResponse | null>;
  isLoading: boolean;
  isError: boolean;
  error: string;
  /** The same text as `error` (`''` when none), readable right after `await fetch()`. */
  readError: () => string;
  reset: () => void;
};

export const usePasswordlessComplete: UsePasswordlessCompleteProps = () => {
  const passflow = usePassflow();
  const [errorMessage, setErrorMessageState] = useState('');
  const errorRef = useRef('');
  const setErrorMessage = useCallback((value: string) => {
    errorRef.current = value;
    setErrorMessageState(value);
  }, []);
  const readError = useCallback(() => errorRef.current, []);
  // Counts checks and resets: a refusal of an earlier check says nothing about the code on the screen now.
  const latest = useRef(0);
  const [isError, setIsError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const fetch = useCallback(
    async (
      payload: PassflowPasswordlessSignInCompletePayload,
      options?: PassflowAuthOptions,
    ): Promise<PassflowValidationResponse | null> => {
      latest.current += 1;
      const own = latest.current;
      setIsLoading(true);
      setIsError(false);
      setErrorMessage('');

      try {
        const answer = await passflow.passwordlessSignInComplete(payload, options);
        if (lacksSession(passflow, answer)) throw new Error('The answer carries no session');
        // No screen using this hook routes an emailed-code step.
        if (readEmailVerificationStep(answer) !== null) throw new Error('Unexpected email verification step');
        return answer;
      } catch (error) {
        console.error('[passflow] passwordless verification failed', error);
        if (own !== latest.current) return null;
        setIsError(true);
        // Only a typed code carries its challenge type; an opened link sends none.
        setErrorMessage(passwordlessCompleteErrorMessage(error, payload.challenge_type === 'otp'));
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [passflow, setErrorMessage],
  );

  const reset = () => {
    latest.current += 1;
    setIsError(false);
    setErrorMessage('');
    setIsLoading(false);
  };

  return {
    fetch,
    isLoading,
    isError,
    error: errorMessage,
    readError,
    reset,
  } as const;
};
