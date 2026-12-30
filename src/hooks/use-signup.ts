import type {
  PassflowAuthOptions,
  PassflowPasskeyRegisterStartPayload,
  PassflowPasswordlessResponse,
  PassflowPasswordlessSignInPayload,
  PassflowSecurityKeyRegisterStartPayload,
  PassflowSignUpPayload,
} from '@passflow/core';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { PassflowContext } from '@/context';
import type { AuthUiError, CredentialAuthOperation } from '@/types';
import { accountExistsErrorFrom, authErrorFrom, invitationEnd, withoutOwnRedirect } from '@/utils';
import { clearInvitationReturn } from '@/utils/invitation-return';
import { lacksSession } from '@/utils/lacks-session';
import { withFullRedirect } from '@/utils/redirect-url';
import { type UseEmailCodeStep, useEmailCodeStep } from './use-email-code-step';
import { usePassflow } from './use-passflow';
import type { SignInOutcome } from './use-signin';

type SignUpPayload =
  | PassflowPasskeyRegisterStartPayload
  | PassflowSecurityKeyRegisterStartPayload
  | PassflowSignUpPayload
  | PassflowPasswordlessSignInPayload;

export type UseSignUpProps = () => {
  /**
   * Resolves a {@link SignInOutcome} for a password, passkey or security-key sign-up, the server's answer for a
   * passwordless one, and `false` when the request failed or entered the emailed-code step. `options` is passed to
   * core as the request's last argument.
   */
  fetch: (
    payload: SignUpPayload,
    type: CredentialAuthOperation,
    options?: PassflowAuthOptions,
  ) => Promise<false | SignInOutcome | PassflowPasswordlessResponse>;
  isLoading: boolean;
  isError: boolean;
  error: AuthUiError | null;
  /** The error the latest fetch set; null after a success or a reset. Synchronous, unlike `error`. */
  readError: () => AuthUiError | null;
  reset: () => void;
  /**
   * The emailed-code step. A password, passkey or security-key request the server answers with a code (or a link)
   * enters it, and `fetch` resolves `false`: there is no session yet. Only a password step can resend its code.
   */
  emailCode: UseEmailCodeStep;
};

export const useSignUp: UseSignUpProps = () => {
  const passflow = usePassflow();
  const issuedAddress = useContext(PassflowContext)?.hosted?.issuedAddress;
  // The password request is kept only to repeat it for "Resend code"; never rendered, logged or stored.
  const lastPasswordPayloadRef = useRef<PassflowSignUpPayload | null>(null);
  const resendPasswordRequest = useCallback(async () => {
    const payload = lastPasswordPayloadRef.current;
    if (!payload) throw new Error('Nothing to resend');
    return passflow.signUp(payload);
  }, [passflow]);
  const [isError, setIsError] = useState(false);
  const [error, setErrorState] = useState<AuthUiError | null>(null);
  // Read right after `await fetch()`, before the state above has rendered.
  const errorRef = useRef<AuthUiError | null>(null);
  const setError = useCallback((value: AuthUiError | null) => {
    errorRef.current = value;
    setErrorState(value);
  }, []);
  const readError = useCallback(() => errorRef.current, []);
  const [isLoading, setIsLoading] = useState(false);
  const showEndedStep = (refusal: AuthUiError) => {
    setIsError(true);
    setError(refusal);
  };
  const emailCode = useEmailCodeStep({
    resend: resendPasswordRequest,
    onRelease: () => {
      lastPasswordPayloadRef.current = null;
    },
    onAccountExists: showEndedStep,
    onCompanyLogin: showEndedStep,
  });

  useEffect(
    () => () => {
      lastPasswordPayloadRef.current = null;
    },
    [],
  );

  const fetch = useCallback(
    async (
      requested: SignUpPayload,
      type: CredentialAuthOperation,
      options?: PassflowAuthOptions,
    ): Promise<false | SignInOutcome | PassflowPasswordlessResponse> => {
      if (issuedAddress) clearInvitationReturn();
      setIsLoading(true);
      setIsError(false);
      setError(null);
      const cleanup = () => setIsLoading(false);
      const sent = requested as SignUpPayload & { redirect_url?: string; invite_token?: string };
      const payload = passflow.hostedSession ? withoutOwnRedirect(sent, window.location.origin) : withFullRedirect(sent);
      // Only a request the server accepted may say where its sign-in ends.
      const keepIssuedAddress = (answer: unknown) => {
        if (issuedAddress) issuedAddress.current = invitationEnd(payload.invite_token, answer);
      };

      try {
        if (type === 'password') {
          const answer = await passflow.signUp(payload as PassflowSignUpPayload, options);
          if (lacksSession(passflow, answer)) throw new Error('The answer carries no session');
          keepIssuedAddress(answer);
          // Held before entering: a link answer releases it at once, a code answer keeps it for resend.
          lastPasswordPayloadRef.current = payload as PassflowSignUpPayload;
          if (emailCode.enter(answer)) return false;
          lastPasswordPayloadRef.current = null;
        } else if (type === 'passkey' || type === 'security-key') {
          const answer =
            type === 'passkey'
              ? await passflow.passkeyRegister(payload as PassflowPasskeyRegisterStartPayload, options)
              : await passflow.securityKeyRegister(payload as PassflowSecurityKeyRegisterStartPayload, options);
          if (lacksSession(passflow, answer)) throw new Error('The answer carries no session');
          keepIssuedAddress(answer);
          // Repeating the request would open another browser prompt and create another credential, so this step
          // cannot resend.
          if (emailCode.enter(answer, { canResend: false })) return false;
        } else {
          const passwordlessResponse = await passflow.passwordlessSignIn(payload as PassflowPasswordlessSignInPayload, options);
          keepIssuedAddress(passwordlessResponse);
          cleanup();
          return passwordlessResponse;
        }
        cleanup();
        return passflow.isTwoFactorVerificationRequired() ? 'two-factor-required' : 'signed-in';
      } catch (error) {
        console.error(`[passflow] ${type} sign-up failed`, error);
        setIsError(true);
        const accountExists = type === 'passwordless' ? null : accountExistsErrorFrom(error, payload);
        setError(accountExists ?? authErrorFrom(error, 'sign-up', type, Boolean(payload.invite_token)));
        cleanup();
        return false;
      } finally {
        cleanup();
      }
    },
    [passflow, issuedAddress, emailCode.enter, setError],
  );

  const reset = () => {
    setIsError(false);
    setError(null);
    setIsLoading(false);
  };

  return { fetch, isLoading, isError, error, readError, reset, emailCode } as const;
};
