import type { TwoFactorChallengeResponse, TwoFactorMethod, TwoFactorVerifyResponseV2 } from '@passflow/core';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { useCallback, useMemo, useState } from 'react';
import type { TwoFactorError } from '@/types/two-factor-errors';
import { twoFactorTryAgainMessage } from '@/utils/auth-error';
import { classifyTwoFactorError } from '@/utils/classify-two-factor-error';
import { withoutSpaces } from '@/utils/recovery-code';
import { usePassflow } from './use-passflow';

/** A second factor the sign-in screen can take. */
export type TwoFactorSignInMethod = Extract<
  TwoFactorMethod,
  'totp' | 'email_otp' | 'sms_otp' | 'passkey' | 'push_webpush' | 'recovery_codes'
>;

/** `prompting`: the browser is asking for the passkey. `verifying`: the server is checking the answer. */
export type TwoFactorPasskeyPhase = 'idle' | 'prompting' | 'verifying';

/** What a challenge request or a switch came to, for the caller that awaited it. */
export type TwoFactorChallengeResult =
  | { ok: true; challenge: TwoFactorChallengeResponse }
  | { ok: false; error: TwoFactorError };

export type UseTwoFactorChallengeReturn = {
  challenge: TwoFactorChallengeResponse | null;
  isLoading: boolean;
  error: Error | null;
  /** `error`, classified from the server's error id and status. */
  errorDetails: TwoFactorError | null;
  requestChallenge: (firstFactorMethod?: string) => Promise<TwoFactorChallengeResult>;
  verify: (response: string, trustDevice?: boolean) => Promise<TwoFactorVerifyResponseV2 | null>;
  /**
   * Asks the browser for the challenge's passkey and verifies it. It prompts, so call it from a press.
   * Resolves `null` when the browser gave no passkey (`cancelled`, nothing was sent) or the check failed (`error`).
   */
  verifyPasskey: (options?: { trustDevice?: boolean }) => Promise<TwoFactorVerifyResponseV2 | null>;
  /** The step `verifyPasskey` is at. */
  passkeyPhase: TwoFactorPasskeyPhase;
  /** The last `verifyPasskey` got no passkey from the browser: cancelled, timed out, or none here. */
  cancelled: boolean;
  switchMethod: (method: TwoFactorMethod) => Promise<TwoFactorChallengeResult>;
  /**
   * Sends a new emailed or texted code for the current method. The answer has a new challenge, and the old code stops
   * working. Only a press calls it: asking for a challenge again without it sends nothing.
   */
  resend: () => Promise<TwoFactorChallengeResult>;
  /** A `resend` is in flight. */
  isResending: boolean;
  selectedMethod: TwoFactorMethod | null;
  /** The method the current challenge says to offer first; after a switch, the one the switch answered with. */
  suggestedMethod: TwoFactorMethod | null;
  /** The server's masked account name for this sign-in, when it sends one. */
  accountHint: string | null;
  /** Every method the current challenge can be answered with, the suggestion first. */
  methods: TwoFactorMethod[];
  /** The other methods the sign-in screen can take in this browser, the suggestion first. */
  offeredMethods: TwoFactorSignInMethod[];
  /** Forgets `error` and `cancelled`, and keeps the challenge. */
  clearError: () => void;
  reset: () => void;
};

/** The methods a challenge offers, one entry each: the suggestion, then its own method, then the alternatives. */
export const challengeMethods = (challenge: TwoFactorChallengeResponse | null): TwoFactorMethod[] =>
  challenge
    ? [...new Set([challenge.suggested_method ?? challenge.method, challenge.method, ...(challenge.alternative_methods ?? [])])]
    : [];

/**
 * Whether the sign-in screen can take the method in this browser. A push approval needs nothing of this browser: the
 * user answers it on another one.
 */
export const isSignInMethod = (method: TwoFactorMethod): method is TwoFactorSignInMethod =>
  method === 'totp' ||
  method === 'email_otp' ||
  method === 'sms_otp' ||
  method === 'push_webpush' ||
  method === 'recovery_codes' ||
  (method === 'passkey' && typeof window !== 'undefined' && Boolean(window.PublicKeyCredential));

const PASSKEY_OPTION_KEYS = ['challenge', 'rpId', 'userVerification', 'timeout', 'allowCredentials'] as const;

/**
 * The browser's request options from `webauthn_options`, which is an object or the JSON text of one; null when it is
 * neither. Only fields that are WebAuthn request options pass: the text also carries the server's own.
 */
const passkeyOptionsFrom = (raw: unknown): PublicKeyCredentialRequestOptionsJSON | null => {
  try {
    const source = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown> | null | undefined;
    if (typeof source?.challenge !== 'string') return null;
    const entries = PASSKEY_OPTION_KEYS.map((key) => [key, source[key]] as const);
    return Object.fromEntries(
      entries.filter(([, value]) => value !== undefined && value !== null),
    ) as unknown as PublicKeyCredentialRequestOptionsJSON;
  } catch {
    return null;
  }
};

export type UseTwoFactorChallengeOptions = {
  /**
   * The relying party a passkey second factor is checked against, the value the first factor's passkey takes. Sent with
   * every challenge request and switch when it has a value; without it the server uses the request's origin.
   */
  relyingPartyId?: string;
};

/**
 * Hook to manage the v2 two-factor challenge flow with multi-method support
 */
export const useTwoFactorChallenge = ({ relyingPartyId }: UseTwoFactorChallengeOptions = {}): UseTwoFactorChallengeReturn => {
  const passflow = usePassflow();
  const relyingParty = relyingPartyId ? { relying_party_id: relyingPartyId } : {};
  const [challenge, setChallenge] = useState<TwoFactorChallengeResponse | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<TwoFactorMethod | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isResending, setIsResending] = useState<boolean>(false);
  const [error, setError] = useState<Error | null>(null);
  const [passkeyPhase, setPasskeyPhase] = useState<TwoFactorPasskeyPhase>('idle');
  const [cancelled, setCancelled] = useState<boolean>(false);

  const clearError = useCallback(() => {
    setError(null);
    setCancelled(false);
  }, []);

  /** A refused first code that names the sign-in's challenge keeps its other methods on offer. */
  const keepRefusedChallenge = useCallback((e: unknown): TwoFactorError => {
    const classified = classifyTwoFactorError(e);
    const refused = classified.challenge;
    // Held as the refused method's challenge: no code is pending under it, but a switch to another method takes its id.
    if (refused?.suggested_method) {
      setChallenge({
        challenge_id: refused.challenge_id,
        method: refused.suggested_method,
        suggested_method: refused.suggested_method,
        alternative_methods: refused.alternative_methods,
        expires_at: '',
      });
      setSelectedMethod(refused.suggested_method);
    }
    return classified;
  }, []);

  const requestChallenge = useCallback(
    async (firstFactorMethod?: string): Promise<TwoFactorChallengeResult> => {
      setIsLoading(true);
      clearError();

      try {
        const response = await passflow.twoFactor.requestChallenge({
          first_factor_method: firstFactorMethod,
          ...relyingParty,
        });
        setChallenge(response);
        setSelectedMethod(response.method);
        return { ok: true, challenge: response };
      } catch (e) {
        setError(e as Error);
        setChallenge(null);
        return { ok: false, error: keepRefusedChallenge(e) };
      } finally {
        setIsLoading(false);
      }
    },
    [passflow, clearError, keepRefusedChallenge, relyingPartyId],
  );

  const verify = useCallback(
    async (response: string, trustDevice = false): Promise<TwoFactorVerifyResponseV2 | null> => {
      if (!challenge?.challenge_id) {
        setError(new Error('No active challenge session'));
        return null;
      }

      setIsLoading(true);
      clearError();

      try {
        const method = selectedMethod || challenge.method;
        const result = await passflow.twoFactor.verifyV2({
          challenge_id: challenge.challenge_id,
          method,
          response: method === 'recovery_codes' ? withoutSpaces(response) : response,
          trust_device: trustDevice,
        });
        return result;
      } catch (e) {
        setError(e as Error);
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [passflow, challenge, selectedMethod, clearError],
  );

  const verifyPasskey = useCallback(
    async ({ trustDevice = false }: { trustDevice?: boolean } = {}): Promise<TwoFactorVerifyResponseV2 | null> => {
      clearError();
      const optionsJSON = passkeyOptionsFrom(challenge?.webauthn_options);
      if (!challenge?.challenge_id || !optionsJSON) {
        setError(new Error(twoFactorTryAgainMessage));
        return null;
      }

      setIsLoading(true);
      setPasskeyPhase('prompting');

      try {
        let response: string;
        try {
          // Loaded on demand: only a passkey needs it.
          const { startAuthentication } = await import('@simplewebauthn/browser');
          response = JSON.stringify(await startAuthentication({ optionsJSON }));
        } catch {
          setCancelled(true);
          return null;
        }

        setPasskeyPhase('verifying');
        return await passflow.twoFactor.verifyV2({
          challenge_id: challenge.challenge_id,
          method: 'passkey',
          response,
          ...(trustDevice ? { trust_device: true } : {}),
        });
      } catch (e) {
        setError(e as Error);
        return null;
      } finally {
        setPasskeyPhase('idle');
        setIsLoading(false);
      }
    },
    [passflow, challenge, clearError],
  );

  const switchMethod = useCallback(
    async (method: TwoFactorMethod): Promise<TwoFactorChallengeResult> => {
      if (!challenge?.challenge_id) {
        const missing = new Error('No active challenge session');
        setError(missing);
        return { ok: false, error: classifyTwoFactorError(missing) };
      }

      setIsLoading(true);
      clearError();

      try {
        const response = await passflow.twoFactor.switchToAlternative({
          challenge_id: challenge.challenge_id,
          method,
          ...relyingParty,
        });
        setChallenge(response);
        setSelectedMethod(method);
        return { ok: true, challenge: response };
      } catch (e) {
        setError(e as Error);
        return { ok: false, error: classifyTwoFactorError(e) };
      } finally {
        setIsLoading(false);
      }
    },
    [passflow, challenge, clearError, relyingPartyId],
  );

  const resend = useCallback(async (): Promise<TwoFactorChallengeResult> => {
    const method = selectedMethod ?? challenge?.method;
    if (!challenge?.challenge_id || !method) {
      const missing = new Error('No active challenge session');
      setError(missing);
      return { ok: false, error: classifyTwoFactorError(missing) };
    }

    setIsResending(true);
    clearError();

    try {
      const response = await passflow.twoFactor.switchToAlternative({
        challenge_id: challenge.challenge_id,
        method,
        resend: true,
        ...relyingParty,
      });
      setChallenge(response);
      setSelectedMethod(response.method);
      return { ok: true, challenge: response };
    } catch (e) {
      setError(e as Error);
      return { ok: false, error: classifyTwoFactorError(e) };
    } finally {
      setIsResending(false);
    }
  }, [passflow, challenge, selectedMethod, clearError, relyingPartyId]);

  const reset = useCallback(() => {
    setChallenge(null);
    setSelectedMethod(null);
    clearError();
    setPasskeyPhase('idle');
    setIsLoading(false);
  }, [clearError]);

  // One object per error: an effect on it runs once for each failure.
  const errorDetails = useMemo(() => (error ? classifyTwoFactorError(error) : null), [error]);
  const methods = challengeMethods(challenge);

  return {
    challenge,
    isLoading,
    error,
    errorDetails,
    requestChallenge,
    verify,
    verifyPasskey,
    passkeyPhase,
    cancelled,
    switchMethod,
    resend,
    isResending,
    selectedMethod,
    // Read from the current challenge on every render: a switch replaces the challenge, and these follow it.
    suggestedMethod: challenge?.suggested_method ?? challenge?.method ?? null,
    accountHint: challenge?.account_hint ?? null,
    methods,
    offeredMethods: methods.filter(isSignInMethod).filter((method) => method !== challenge?.method),
    clearError,
    reset,
  };
};
