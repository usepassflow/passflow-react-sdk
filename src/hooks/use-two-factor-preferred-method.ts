import type { TwoFactorMethod } from '@passflow/core';
import { useCallback, useMemo, useState } from 'react';
import { setupErrorMessageFrom } from '@/utils/auth-error';
import { isUpgradeFailure } from '@/utils/upgrade-failure';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';
import { usePassflow } from './use-passflow';
import { useTwoFactorMethods } from './use-two-factor-methods';

export type UseTwoFactorPreferredMethodProps = () => {
  /** What the user can present at sign-in on this app, in the order sign-in offers it; one entry per method. */
  methods: TwoFactorMethod[];
  /** The method the user asked to be offered first at sign-in, or null with no preference. */
  preferred: TwoFactorMethod | null;
  /**
   * Stores the preference. On success `preferred` becomes the server's answer, without a refetch.
   *
   * @returns true when the server stored it
   */
  setPreferred: (method: TwoFactorMethod) => Promise<boolean>;
  /**
   * Removes the preference. On success `preferred` becomes null, without a refetch.
   *
   * @returns true when the server removed it
   */
  clearPreferred: () => Promise<boolean>;
  refetch: () => Promise<void>;
  /** The methods and the preference are being read. */
  isLoading: boolean;
  /** A set or a clear is in flight. */
  isSaving: boolean;
  /** The last read failed. A failed write leaves it alone and sets `saveError`. */
  isError: boolean;
  errorMessage: string;
  /**
   * What the last set or clear failed with, as thrown; null when it worked and while the next one runs.
   * `serverErrorIdFrom` reads the server's error id from it.
   */
  saveError: unknown;
};

/**
 * Hook to read and change the second-factor method the signed-in user prefers at sign-in
 */
export const useTwoFactorPreferredMethod: UseTwoFactorPreferredMethodProps = () => {
  const passflow = usePassflow();
  const { availableMethods, error: methodsError, refresh } = useTwoFactorMethods();
  const [preferred, setPreferredState] = useState<TwoFactorMethod | null>(null);
  const [preferredError, setPreferredError] = useState<Error | null>(null);
  // True from the first render: a server render shows the loading state, not "no methods".
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  const refetch = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setPreferredError(null);
    try {
      // The methods read never rejects: it keeps its own failure in `methodsError`.
      const [, stored] = await Promise.all([refresh(), passflow.getPreferredTwoFactorMethod()]);
      setPreferredState(stored);
    } catch (e) {
      setPreferredError(e as Error);
    } finally {
      setIsLoading(false);
    }
  }, [passflow, refresh]);

  const save = useCallback(async (write: () => Promise<TwoFactorMethod | null>): Promise<boolean> => {
    setIsSaving(true);
    setSaveError(null);
    try {
      setPreferredState(await write());
      return true;
    } catch (e) {
      if (!isUpgradeFailure(e)) setSaveError(e);
      return false;
    } finally {
      setIsSaving(false);
    }
  }, []);

  const setPreferred = useCallback(
    (method: TwoFactorMethod) => save(() => passflow.setPreferredTwoFactorMethod(method)),
    [passflow, save],
  );

  const clearPreferred = useCallback(
    () => save(() => passflow.clearPreferredTwoFactorMethod().then(() => null)),
    [passflow, save],
  );

  useIsomorphicLayoutEffect(() => {
    void refetch();
  }, [refetch]);

  // A user can hold several passkeys: one entry per method.
  const methods = useMemo(() => [...new Set(availableMethods)], [availableMethods]);
  const readError = methodsError ?? preferredError;

  return {
    methods,
    preferred,
    setPreferred,
    clearPreferred,
    refetch,
    isLoading,
    isSaving,
    isError: readError !== null,
    errorMessage: setupErrorMessageFrom(readError) ?? readError?.message ?? '',
    saveError,
  };
};
