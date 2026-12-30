import type {
  PassflowAuthOptions,
  PassflowPasskeyAuthenticateStartPayload,
  PassflowPasswordlessResponse,
  PassflowPasswordlessSignInPayload,
  PassflowSecurityKeyAuthenticateStartPayload,
  PassflowSignInPayload,
} from '@passflow/core';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { PassflowContext } from '@/context';
import type { AuthUiError, CredentialAuthOperation } from '@/types';
import {
  authErrorFor,
  authErrorFrom,
  emailSharedUnverifiedErrorId,
  invitationEnd,
  passwordChangeRequiredErrorId,
  passwordChangeRequiredMessage,
  serverErrorIdFrom,
  serverMessageFor,
  withoutOwnRedirect,
} from '@/utils';
import { clearInvitationReturn } from '@/utils/invitation-return';
import { lacksSession } from '@/utils/lacks-session';
import { withFullRedirect } from '@/utils/redirect-url';
import { type UseEmailCodeStep, useEmailCodeStep } from './use-email-code-step';
import { usePassflow } from './use-passflow';

type SignInPayload =
  | PassflowPasskeyAuthenticateStartPayload
  | PassflowSecurityKeyAuthenticateStartPayload
  | PassflowSignInPayload
  | PassflowPasswordlessSignInPayload;

/**
 * How a password, passkey or security-key sign-in ended. `'two-factor-required'` means core holds a pending sign-in that still owes
 * a second factor: there is no session yet.
 */
export type SignInOutcome = 'signed-in' | 'two-factor-required';

export type UseSignInOptions = {
  /**
   * Called when the server refuses the sign-in until the password is changed. `fetch` then resolves `false` and sets
   * no form error; send the user to the password reset. `notice` is the server's message for the user. Without this
   * option, the same message shows as the form error.
   */
  onPasswordChangeRequired?: (notice: string) => void;
  /**
   * Called when the server refuses a password sign-in because several accounts share the email and none confirmed
   * it. Return `true` once the email link, which confirms the email, is on its way: `fetch` then resolves `false` and
   * sets no form error. Return a text to show it as the form error. `options` are the refused request's. Without this
   * option, or when it returns `false`, the server's message shows as the form error.
   */
  onEmailSharedUnverified?: (options?: PassflowAuthOptions) => boolean | string;
};

export type UseSignInProps = (options?: UseSignInOptions) => {
  /**
   * Resolves a {@link SignInOutcome} for a password, passkey or security-key sign-in, the server's answer for a
   * passwordless one, and `false` when the request failed, was superseded, or entered the emailed-code step. `options`
   * is passed to core as the request's last argument.
   */
  fetch: (
    payload: SignInPayload,
    type: CredentialAuthOperation,
    options?: PassflowAuthOptions,
  ) => Promise<false | SignInOutcome | PassflowPasswordlessResponse>;
  isLoading: boolean;
  isError: boolean;
  error: AuthUiError | null;
  /** The error the latest fetch set; null after a success, a reset or a cancel. Synchronous, unlike `error`. */
  readError: () => AuthUiError | null;
  reset: () => void;
  /** Abandons the passkey request in flight: the form returns with a cancelled error, and this hook ignores the request's late result. core may still finish a sign-in that completes later. */
  cancelPasskey: () => void;
  /** The sign-in method whose request is in flight, `null` when none is. */
  pendingOperation: CredentialAuthOperation | null;
  /**
   * The emailed-code step. A password, passkey or security-key request the server answers with a code (or a link)
   * enters it, and `fetch` resolves `false`: there is no session yet. Only a password step can resend its code.
   */
  emailCode: UseEmailCodeStep;
};

export const useSignIn: UseSignInProps = ({ onPasswordChangeRequired, onEmailSharedUnverified } = {}) => {
  const passflow = usePassflow();
  const issuedAddress = useContext(PassflowContext)?.hosted?.issuedAddress;
  const onPasswordChangeRequiredRef = useRef(onPasswordChangeRequired);
  onPasswordChangeRequiredRef.current = onPasswordChangeRequired;
  const onEmailSharedUnverifiedRef = useRef(onEmailSharedUnverified);
  onEmailSharedUnverifiedRef.current = onEmailSharedUnverified;
  // The password request is kept only to repeat it for "Resend code"; never rendered, logged or stored.
  const lastPasswordPayloadRef = useRef<PassflowSignInPayload | null>(null);
  const resendPasswordRequest = useCallback(async () => {
    const payload = lastPasswordPayloadRef.current;
    if (!payload) throw new Error('Nothing to resend');
    return passflow.signIn(payload);
  }, [passflow]);
  const emailCode = useEmailCodeStep({
    resend: resendPasswordRequest,
    onRelease: () => {
      lastPasswordPayloadRef.current = null;
    },
    onCompanyLogin: (refusal) => {
      setIsError(true);
      setError(refusal);
    },
  });

  useEffect(
    () => () => {
      lastPasswordPayloadRef.current = null;
    },
    [],
  );
  const [error, setErrorState] = useState<AuthUiError | null>(null);
  // Read right after `await fetch()`, before the state above has rendered.
  const errorRef = useRef<AuthUiError | null>(null);
  const setError = useCallback((value: AuthUiError | null) => {
    errorRef.current = value;
    setErrorState(value);
  }, []);
  const readError = useCallback(() => errorRef.current, []);
  const [isError, setIsError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingOperation, setPendingOperation] = useState<CredentialAuthOperation | null>(null);
  const attemptRef = useRef(0);

  const fetch = useCallback(
    async (
      requested: SignInPayload,
      type: CredentialAuthOperation,
      options?: PassflowAuthOptions,
    ): Promise<false | SignInOutcome | PassflowPasswordlessResponse> => {
      attemptRef.current += 1;
      const attempt = attemptRef.current;
      const isCurrent = () => attempt === attemptRef.current;
      const sent = requested as SignInPayload & { redirect_url?: string; invite_token?: string };
      const payload = passflow.hostedSession ? withoutOwnRedirect(sent, window.location.origin) : withFullRedirect(sent);
      // Only a request the server accepted may say where its sign-in ends.
      const keepIssuedAddress = (answer: unknown) => {
        if (issuedAddress) issuedAddress.current = invitationEnd(payload.invite_token, answer);
      };
      if (issuedAddress) clearInvitationReturn();
      setIsLoading(true);
      setPendingOperation(type);
      setIsError(false);
      setError(null);

      try {
        if (type === 'password') {
          const answer = await passflow.signIn(payload as PassflowSignInPayload, options);
          if (!isCurrent()) return false;
          if (lacksSession(passflow, answer)) throw new Error('The answer carries no session');
          keepIssuedAddress(answer);
          // Held before entering: a link answer releases it at once, a code answer keeps it for resend.
          lastPasswordPayloadRef.current = payload as PassflowSignInPayload;
          if (emailCode.enter(answer)) return false;
          lastPasswordPayloadRef.current = null;
        } else if (type === 'passkey' || type === 'security-key') {
          const answer =
            type === 'passkey'
              ? await passflow.passkeyAuthenticate(payload as PassflowPasskeyAuthenticateStartPayload, options)
              : await passflow.securityKeyAuthenticate(payload as PassflowSecurityKeyAuthenticateStartPayload, options);
          if (!isCurrent()) return false;
          if (lacksSession(passflow, answer)) throw new Error('The answer carries no session');
          keepIssuedAddress(answer);
          // Repeating the request would open another browser prompt, so this step cannot resend.
          if (emailCode.enter(answer, { canResend: false })) return false;
        } else {
          const answer = await passflow.passwordlessSignIn(payload as PassflowPasswordlessSignInPayload, options);
          if (!isCurrent()) return false;
          keepIssuedAddress(answer);
          return answer;
        }
        if (!isCurrent()) return false;
        return passflow.isTwoFactorVerificationRequired() ? 'two-factor-required' : 'signed-in';
      } catch (error) {
        if (!isCurrent()) return false;
        const handlePasswordChange = onPasswordChangeRequiredRef.current;
        if (handlePasswordChange && serverErrorIdFrom(error) === passwordChangeRequiredErrorId) {
          handlePasswordChange(serverMessageFor(error) ?? passwordChangeRequiredMessage);
          return false;
        }
        const isEmailShared = type === 'password' && serverErrorIdFrom(error) === emailSharedUnverifiedErrorId;
        const handled = isEmailShared && onEmailSharedUnverifiedRef.current?.(options);
        if (handled === true) return false;
        console.error(`[passflow] ${type} sign-in failed`, error);
        const shown = authErrorFrom(error, 'sign-in', type, Boolean(payload.invite_token));
        setIsError(true);
        setError(handled ? { ...shown, message: handled } : shown);
        return false;
      } finally {
        if (isCurrent()) {
          setIsLoading(false);
          setPendingOperation(null);
        }
      }
    },
    [passflow, issuedAddress, emailCode.enter, setError],
  );

  const reset = () => {
    setIsError(false);
    setError(null);
    setIsLoading(false);
    setPendingOperation(null);
  };

  const cancelPasskey = useCallback(() => {
    attemptRef.current += 1;
    setIsLoading(false);
    setPendingOperation(null);
    setIsError(true);
    // Shown to the user, but not a failed fetch: readError() stays null.
    errorRef.current = null;
    setErrorState({ message: 'Passkey sign-in was cancelled.', scope: authErrorFor('sign-in', 'passkey').scope });
  }, []);

  return { fetch, isLoading, isError, error, readError, reset, cancelPasskey, pendingOperation, emailCode } as const;
};
