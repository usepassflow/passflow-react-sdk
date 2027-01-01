import { type Passflow, TokenDeliveryMode } from '@passflow/core';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { UpgradeContext } from '@/context/upgrade-context';
import { serverMessageFor } from '@/utils/auth-error';
import { refusesHostedSignIn } from '@/utils/server-screens';
import { isUpgradeFailure } from '@/utils/upgrade-failure';
import { useAppSettings } from './use-app-settings';
import { usePassflow } from './use-passflow';

export type RecoveryCodesOfferPhase = 'closed' | 'offer' | 'codes';

type CodesStatus = {
  left: number;
  /** The page holds the tokens and has no refresh token, so a step-up is a new login. */
  stepsUpByLogin: boolean;
};

const REQUIRED_LEVEL = 2;
const RECENT_LOGIN_SECONDS = 600;

/** The server makes codes only after a login of the last 10 minutes at level 2. */
const isLoginEnough = (passflow: Passflow): boolean => {
  const token = passflow.getParsedTokens()?.access_token;
  const loggedInAt = token?.auth_time ?? token?.iat ?? 0;
  return Number(token?.acr ?? 0) >= REQUIRED_LEVEL && Date.now() / 1000 - loggedInAt <= RECENT_LOGIN_SECONDS;
};

/**
 * Recovery codes for a signed-in person: offered after their first passkey, and on request. The codes are shown once and
 * kept nowhere.
 */
export const useRecoveryCodesOffer = () => {
  const passflow = usePassflow();
  const { appSettings } = useAppSettings();
  const hasOwnSignIn = useContext(UpgradeContext)?.hasOwnSignIn ?? false;
  const [status, setStatus] = useState<CodesStatus | null>(null);
  const [phase, setPhase] = useState<RecoveryCodesOfferPhase>('closed');
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State is late for a second press: each call makes new codes, and the first ones would stop working.
  const inFlight = useRef(false);
  const takesCodes = appSettings?.recovery?.methods?.includes('recovery_code') ?? false;
  const canLogInAgain = hasOwnSignIn || !refusesHostedSignIn(appSettings ?? undefined, false);

  /** Null when the person can get no codes here, or when that cannot be read. */
  const readStatus = useCallback(async (): Promise<CodesStatus | null> => {
    if (!takesCodes) return null;
    try {
      const { enabled, recovery_codes_remaining } = await passflow.getTwoFactorStatus();
      // With an authenticator app, new codes need a code from it.
      if (enabled) return null;
      const tokens = passflow.getDeliveryMode() === TokenDeliveryMode.JsonBody ? await passflow.getTokens(false) : undefined;
      return { left: recovery_codes_remaining, stepsUpByLogin: tokens !== undefined && !tokens.refresh_token };
    } catch {
      return null;
    }
  }, [passflow, takesCodes]);

  useEffect(() => {
    void readStatus().then(setStatus);
  }, [readStatus]);

  const needsLogin = (read: CodesStatus): boolean => read.stepsUpByLogin && !isLoginEnough(passflow);
  const canGetCodes = (read: CodesStatus): boolean => canLogInAgain || !needsLogin(read);

  /** Reads the status again: the offer names the codes that stop working. */
  const openWhen = async (isWanted: (read: CodesStatus) => boolean): Promise<void> => {
    const read = await readStatus();
    setStatus(read);
    // A second press must not take codes off the screen.
    if (read && isWanted(read) && canGetCodes(read)) setPhase((now) => (now === 'closed' ? 'offer' : now));
  };

  const open = (): Promise<void> => openWhen(() => true);

  // New codes replace the old ones, so a person who has some left is not asked.
  const openAfterFirstPasskey = (): Promise<void> => openWhen(({ left }) => left === 0);

  const showCodes = async (): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const { recovery_codes } = await passflow.twoFactor.issueRecoveryCodes();
      setCodes(recovery_codes);
      setStatus((read) => read && { ...read, left: recovery_codes.length });
      setPhase('codes');
    } catch (e) {
      if (isUpgradeFailure(e)) return;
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

  return {
    phase,
    codes,
    /** How many codes the person has. Null: there is nothing to offer. */
    codesLeft: status?.left ?? null,
    /** New codes need a new login, and this app cannot open one. */
    mustLogInFirst: status !== null && !canGetCodes(status),
    /** The page knows that the codes may ask for a new login, which leaves the page. */
    mayLogInAgain: status !== null && needsLogin(status),
    busy,
    error,
    open,
    openAfterFirstPasskey,
    showCodes,
    close,
  };
};
