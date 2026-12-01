import { PassflowRecoveryCodesStepUpRequiredError, type TwoFactorCodeMethod } from '@passflow/core';
import { useCallback, useState } from 'react';
import { twoFactorSetupSmsQuotaMessage, twoFactorWrongSentCodeMessage } from '@/utils/auth-error';
import { classifyTwoFactorError, getUserFriendlyErrorMessage } from '@/utils/classify-two-factor-error';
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
  /** Changes with every code sent. */
  setupId: string | null;
  codes: string[];
  busy: boolean;
  resending: boolean;
  error: string | null;
  /** Sends a code to the user's address. Called again, it sends a new one and the old one stops working. */
  start: () => Promise<void>;
  complete: (code: string) => Promise<void>;
  clearError: () => void;
  /** Back to `offer`, from the codes or the step-up notice. */
  done: () => void;
};

const messageFor = (e: unknown): string => {
  const error = classifyTwoFactorError(e);
  if (error.type === 'invalid_code') return twoFactorWrongSentCodeMessage;
  if (error.type === 'sms_quota') return twoFactorSetupSmsQuotaMessage;
  return getUserFriendlyErrorMessage(error);
};

/** Recovery codes for a user whose second factor is an emailed or texted code. */
export const useRecoveryCodesByCode = (via: TwoFactorCodeMethod): UseRecoveryCodesByCodeReturn => {
  const passflow = usePassflow();
  const [phase, setPhase] = useState<RecoveryCodesByCodePhase>('offer');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [setupId, setSetupId] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(async () => {
    const again = setupId !== null;
    (again ? setResending : setBusy)(true);
    setError(null);
    try {
      const answer = await passflow.twoFactor.startRecoveryCodesByCode(via);
      setSetupId(answer.setup_id);
      setSentTo(answer.code_sent_to);
      setPhase('code');
    } catch (e) {
      if (e instanceof PassflowRecoveryCodesStepUpRequiredError) setPhase('step_up');
      else setError(messageFor(e));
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
        if (e instanceof PassflowRecoveryCodesStepUpRequiredError) setPhase('step_up');
        else setError(messageFor(e));
      } finally {
        setBusy(false);
      }
    },
    [passflow, setupId],
  );

  const clearError = useCallback(() => setError(null), []);

  const done = useCallback(() => {
    setPhase('offer');
    setSetupId(null);
    setSentTo(null);
    setCodes([]);
    setError(null);
  }, []);

  return { phase, sentTo, setupId, codes, busy, resending, error, start, complete, clearError, done };
};
