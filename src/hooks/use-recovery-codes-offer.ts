import { UpgradeCancelledError } from '@passflow/core';
import { useRef, useState } from 'react';
import { serverMessageFor } from '@/utils/auth-error';
import { useAppSettings } from './use-app-settings';
import { usePassflow } from './use-passflow';

export type RecoveryCodesOfferPhase = 'closed' | 'offer' | 'codes';

/** Offers recovery codes to a person who just added their first passkey. The codes are shown once and kept nowhere. */
export const useRecoveryCodesOffer = () => {
  const passflow = usePassflow();
  const { appSettings } = useAppSettings();
  const [phase, setPhase] = useState<RecoveryCodesOfferPhase>('closed');
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State is late for a second press: each call makes new codes, and the first ones would stop working.
  const inFlight = useRef(false);

  const open = async (): Promise<void> => {
    if (!appSettings?.recovery?.methods?.includes('recovery_code')) return;
    try {
      // New codes replace the old ones, so a person who has some left is not asked.
      const { recovery_codes_remaining } = await passflow.getTwoFactorStatus();
      if (recovery_codes_remaining === 0) setPhase('offer');
    } catch {
      // No offer: the passkey itself is saved.
    }
  };

  const showCodes = async (): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const { recovery_codes } = await passflow.twoFactor.issueRecoveryCodes();
      setCodes(recovery_codes);
      setPhase('codes');
    } catch (e) {
      // A login prompt the person closed is no failure.
      if (e instanceof UpgradeCancelledError) return;
      setError(serverMessageFor(e) ?? "We couldn't make your recovery codes. Try again later.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const close = (): void => {
    setPhase('closed');
    setCodes([]);
    setError(null);
  };

  return { phase, codes, busy, error, open, showCodes, close };
};
