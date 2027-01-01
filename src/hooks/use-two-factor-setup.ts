import type { TwoFactorCodeMethod, TwoFactorConfirmResponse, TwoFactorSetupResponse } from '@passflow/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  enrollmentFailureFrom,
  setupErrorMessageFrom,
  twoFactorRateLimitedMessage,
  twoFactorWrongCodeMessage,
} from '@/utils/auth-error';
import { isUpgradeFailure } from '@/utils/upgrade-failure';
import { useHydrated } from './use-hydrated';
import { usePassflow } from './use-passflow';

/**
 * `checking` reads whether a signed-in user is enrolled; `enrolled` is a user with two-factor authentication on.
 * A user whose second factor is an emailed or texted code, with no authenticator app, is at `idle`: an authenticator
 * app is still theirs to set up.
 */
export type TwoFactorSetupStep = 'checking' | 'idle' | 'setup' | 'complete' | 'enrolled';

/** The emailed or texted code a user signs in with, and the masked address it goes to. */
export type TwoFactorCodeFactor = { via: TwoFactorCodeMethod; hint: string | null };

export type UseTwoFactorSetupProps = () => {
  setupData: TwoFactorSetupResponse | null;
  recoveryCodes: string[];
  step: TwoFactorSetupStep;
  /** The page was opened from a link that replaces the authenticator the user already has. */
  isReplacement: boolean;
  /** Set for a user whose only second factor is an emailed or texted code: they can get recovery codes by that code. */
  codeFactor: TwoFactorCodeFactor | null;
  beginSetup: () => Promise<TwoFactorSetupResponse | null>;
  confirmSetup: (code: string) => Promise<TwoFactorConfirmResponse | null>;
  reset: () => void;
  /** The user saved the codes, or there were none: the step becomes `enrolled`. */
  finish: () => void;
  isLoading: boolean;
  isError: boolean;
  error: string;
};

/** A rate limit on the link page's confirm is a 400 with an id, so the status alone cannot tell. */
const setupErrorMessage = (e: unknown): string => {
  const failure = enrollmentFailureFrom(e);
  if (failure === 'rate_limited') return twoFactorRateLimitedMessage;
  if (failure === 'wrong_code') return twoFactorWrongCodeMessage;
  return setupErrorMessageFrom(e) ?? (e as Error).message;
};

/**
 * Hook to handle 2FA setup flow (enable 2FA)
 */
export const useTwoFactorSetup: UseTwoFactorSetupProps = () => {
  const passflow = usePassflow();
  const hydrated = useHydrated();
  const [setupData, setSetupData] = useState<TwoFactorSetupResponse | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isError, setIsError] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [codeFactor, setCodeFactor] = useState<TwoFactorCodeFactor | null>(null);
  const [isReplacement] = useState(() => passflow.getMagicLinkSession()?.reset === true);
  // Signed out, as in a setup link or a sign-in waiting on its second factor, there is no status to read.
  // A replacement never reads it either: its user is enrolled, and the enrolled screen has no way to begin.
  // A hosted session never answers here: it can be another account's than the one setting up a factor.
  const [step, setStep] = useState<TwoFactorSetupStep>(() =>
    !passflow.hostedSession && passflow.isAuthenticated() && !isReplacement ? 'checking' : 'idle',
  );

  const checkedRef = useRef(false);
  useEffect(() => {
    if (step !== 'checking' || checkedRef.current) return;
    checkedRef.current = true;
    // A setup link's page enrols an authenticator: its user is never offered codes, so the factors are not read.
    const onLink = passflow.getMagicLinkSession() !== null;
    const read = async () => {
      const [status, registered] = await Promise.allSettled([
        passflow.getTwoFactorStatus(),
        onLink ? Promise.resolve([]) : (async () => passflow.twoFactor.getRegisteredMethods())(),
      ]);
      // Unread, the user can still start: the server refuses a second enrolment.
      const enabled = status.status === 'fulfilled' && status.value.enabled;
      const methods = registered.status === 'fulfilled' && Array.isArray(registered.value) ? registered.value : [];
      const codeOnly = methods.some((item) => item.method === 'totp')
        ? undefined
        : methods.find((item) => item.method === 'email_otp' || item.method === 'sms_otp');
      if (codeOnly) setCodeFactor({ via: codeOnly.method as TwoFactorCodeMethod, hint: codeOnly.code_sent_to_hint || null });
      setStep((current) => (current === 'checking' ? (enabled && !codeOnly ? 'enrolled' : 'idle') : current));
    };
    void read();
  }, [passflow, step]);

  const beginSetup = useCallback(async (): Promise<TwoFactorSetupResponse | null> => {
    setIsLoading(true);
    setIsError(false);
    setError('');
    try {
      const response = await passflow.beginTwoFactorSetup();
      setSetupData(response);
      setStep('setup');
      return response;
    } catch (e) {
      if (isUpgradeFailure(e, passflow.hostedSession !== undefined)) return null;
      setIsError(true);
      setError(setupErrorMessage(e));
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [passflow]);

  const confirmSetup = useCallback(
    async (code: string): Promise<TwoFactorConfirmResponse | null> => {
      setIsLoading(true);
      setIsError(false);
      setError('');
      try {
        const response = await passflow.confirmTwoFactorSetup(code);
        // The answer may carry no codes: an empty list, null or no field.
        setRecoveryCodes(response.recovery_codes ?? []);
        setStep('complete');
        return response;
      } catch (e) {
        if (isUpgradeFailure(e, passflow.hostedSession !== undefined)) return null;
        setIsError(true);
        setError(setupErrorMessage(e));
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [passflow],
  );

  const reset = useCallback(() => {
    setSetupData(null);
    setRecoveryCodes([]);
    setIsError(false);
    setError('');
    setStep('idle');
  }, []);

  const finish = useCallback(() => setStep('enrolled'), []);

  return {
    setupData,
    recoveryCodes,
    // Hydration renders what the signed-out server rendered.
    step: hydrated ? step : 'idle',
    // A link session lives in the browser's memory only, so no server render differs here.
    isReplacement,
    codeFactor,
    beginSetup,
    confirmSetup,
    reset,
    finish,
    isLoading,
    isError,
    error,
  };
};
