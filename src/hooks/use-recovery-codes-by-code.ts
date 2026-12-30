import { PassflowRecoveryCodesStepUpRequiredError, type TwoFactorCodeMethod, UpgradeCancelledError } from '@passflow/core';
import { useCallback, useState } from 'react';
import {
  finishElsewhereMessageFrom,
  twoFactorCodeExpiredNoResendMessage,
  twoFactorSetupSmsQuotaMessage,
  twoFactorWrongSentCodeMessage,
} from '@/utils/auth-error';
import { classifyTwoFactorError, getUserFriendlyErrorMessage } from '@/utils/classify-two-factor-error';
import { sentCodeDigits } from '@/utils/sent-code-digits';
import { isUpgradeFailure } from '@/utils/upgrade-failure';
import { usePassflow } from './use-passflow';

/**
 * `offer`: nothing asked yet. `code`: a code went to the user's address. `step_up`: the session has no sign-in with a
 * stronger factor (an authenticator app, a passkey or a texted code), so the user must sign in with one first. `codes`: the new codes, shown once.
 */
export type RecoveryCodesByCodePhase = 'offer' | 'code' | 'step_up' | 'codes';

export type UseRecoveryCodesByCodeReturn = {
  phase: RecoveryCodesByCodePhase;
  /** The masked address the last code went to. */
  sentTo: string | null;
  /** How many digits the last code has. */
  codeDigits: number;
  /** Changes with every code sent. */
  setupId: string | null;
  codes: string[];
  busy: boolean;
  resending: boolean;
  /**
   * A new code can be asked for. False once the month's texts are spent: the server names no wait, so another send
   * could only be refused.
   */
  canResend: boolean;
  error: string | null;
  /** Sends a code to the user's address. Called again, it sends a new one and the old one stops working. */
  start: () => Promise<void>;
  complete: (code: string) => Promise<void>;
  clearError: () => void;
  /** Back to `offer`, from the codes or the step-up notice. */
  done: () => void;
};

/** With no new code to ask for, an expired code does not point at one. */
/** The server asked for a stronger sign-in, or the step-up prompt ran for the call and did not get one. */
const needsStepUp = (e: unknown): boolean => e instanceof PassflowRecoveryCodesStepUpRequiredError || isUpgradeFailure(e);

const messageFor = (e: unknown, canResend: boolean): string => {
  const error = classifyTwoFactorError(e);
  if (error.type === 'invalid_code') return twoFactorWrongSentCodeMessage;
  if (error.type === 'sms_quota') return twoFactorSetupSmsQuotaMessage;
  if (error.type === 'code_expired' && !canResend) return twoFactorCodeExpiredNoResendMessage;
  // The user is signed in here: a text about a sign-in that can't be finished does not fit.
  if (finishElsewhereMessageFrom(e) !== null) return (e as Error).message;
  return getUserFriendlyErrorMessage(error);
};

/** Recovery codes for a user whose second factor is an emailed or texted code. */
export const useRecoveryCodesByCode = (via: TwoFactorCodeMethod): UseRecoveryCodesByCodeReturn => {
  const passflow = usePassflow();
  const [phase, setPhase] = useState<RecoveryCodesByCodePhase>('offer');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [codeDigits, setCodeDigits] = useState(() => sentCodeDigits(undefined));
  const [setupId, setSetupId] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quotaSpent, setQuotaSpent] = useState(false);

  const start = useCallback(async () => {
    const again = setupId !== null;
    (again ? setResending : setBusy)(true);
    setError(null);
    try {
      const answer = await passflow.twoFactor.startRecoveryCodesByCode(via);
      setSetupId(answer.setup_id);
      setSentTo(answer.code_sent_to);
      setCodeDigits(sentCodeDigits(answer.code_digits));
      setPhase('code');
    } catch (e) {
      // A step-up prompt the user closed: nothing to say, the user chose to stop.
      if (e instanceof UpgradeCancelledError) return;
      if (needsStepUp(e)) setPhase('step_up');
      else {
        // Only a code step has a resend to take away; on the offer, the user can try again next month.
        if (again && classifyTwoFactorError(e).type === 'sms_quota') setQuotaSpent(true);
        setError(messageFor(e, true));
      }
    } finally {
      (again ? setResending : setBusy)(false);
    }
  }, [passflow, via, setupId]);

  const complete = useCallback(
    async (code: string) => {
      if (!setupId) return;
      setBusy(true);
      setError(null);
      try {
        const answer = await passflow.twoFactor.completeRecoveryCodesByCode(setupId, code);
        setCodes(answer.recovery_codes);
        setPhase('codes');
      } catch (e) {
        if (e instanceof UpgradeCancelledError) return;
        if (needsStepUp(e)) setPhase('step_up');
        else setError(messageFor(e, !quotaSpent));
      } finally {
        setBusy(false);
      }
    },
    [passflow, setupId, quotaSpent],
  );

  const clearError = useCallback(() => setError(null), []);

  const done = useCallback(() => {
    setPhase('offer');
    setSetupId(null);
    setSentTo(null);
    setCodes([]);
    setError(null);
    setQuotaSpent(false);
  }, []);

  return {
    phase,
    sentTo,
    codeDigits,
    setupId,
    codes,
    busy,
    resending,
    canResend: !quotaSpent,
    error,
    start,
    complete,
    clearError,
    done,
  };
};
