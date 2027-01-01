import { isPasswordChanged as isChangeOnly, parseToken } from '@passflow/core';
import { useCallback, useContext, useState } from 'react';
import { PassflowContext } from '@/context';
import {
  isPasswordSavedError,
  isSignInRefusedAfterReset,
  newPasswordErrorMessage,
  passwordSavedSignInAgainErrorId,
  redirectOf,
  serverErrorIdFrom,
  signInRefusedAfterResetMessage,
  undefinedOnCatch,
} from '@/utils';
import { afterPasswordReset } from '@/utils/after-password-reset';
import { lacksSession } from '@/utils/lacks-session';
import { readLinkToken } from '@/utils/url-params';
import { type UseEmailCodeStep, useEmailCodeStep } from './use-email-code-step';
import { usePassflow } from './use-passflow';

export type UseResetPasswordProps = () => {
  /**
   * Saves the new password. Pass the reset link's `token` when you have it: without it core looks for `?token=` in
   * the address bar, which a hash or memory router does not keep. Resolves `true` for a session, `false` on an error,
   * when the server asks for an emailed code first (`emailCode` then holds the step), or when it only changed the
   * password (`isPasswordChanged`).
   */
  fetch: (newPassword: string, resetToken?: string) => Promise<boolean>;
  isLoading: boolean;
  isError: boolean;
  error: string;
  /** The password was changed and nobody is signed in: the user logs in with the new one. */
  isPasswordChanged: boolean;
  /**
   * The password was changed, but there is no session: the emailed code that should follow was refused for now (429),
   * the login was refused (`isSignInRefused`), or the user must go back to the app and sign in there. Asking for the
   * password again would be wrong. `error` holds the text to show.
   */
  isPasswordSaved: boolean;
  /** With `isPasswordSaved`: the user signs in from the app they came from, so a link to this page's sign-in is wrong. */
  isSignInFromApp: boolean;
  /**
   * With `isPasswordSaved`: the login that follows the reset was refused. `error` says so, not in the server's words. Never on a link that continues a sign-up: there the same refusal can mean that no account was made.
   */
  isSignInRefused: boolean;
  reset: () => void;
  /** The emailed-code step a password change may answer with. No resend: the reset link is spent. */
  emailCode: UseEmailCodeStep;
};

export const useResetPassword: UseResetPasswordProps = () => {
  const passflow = usePassflow();
  const issuedAddress = useContext(PassflowContext)?.hosted?.issuedAddress;
  const [isError, setIsError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isPasswordChanged, setIsPasswordChanged] = useState(false);
  const [isPasswordSaved, setIsPasswordSaved] = useState(false);
  const [isSignInFromApp, setIsSignInFromApp] = useState(false);
  const [isSignInRefused, setIsSignInRefused] = useState(false);
  const emailCode = useEmailCodeStep();

  const fetch = useCallback(
    async (newPassword: string, resetToken?: string): Promise<boolean> => {
      setIsLoading(true);
      setIsError(false);
      setErrorMessage('');
      const claims = undefinedOnCatch(parseToken)(resetToken ?? readLinkToken() ?? '') as
        | { registration_continuation?: string }
        | null
        | undefined;
      try {
        const answer = resetToken
          ? await passflow.resetPassword(newPassword, undefined, resetToken)
          : await passflow.resetPassword(newPassword);
        if (isChangeOnly(answer)) {
          afterPasswordReset.current = answer.redirect_url;
          setIsPasswordChanged(true);
          return false;
        }
        if (lacksSession(passflow, answer)) throw new Error('The answer carries no session');
        // Kept for the end of this sign-in, which may still owe a code or a second factor.
        if (issuedAddress) issuedAddress.current = { address: answer.redirect_url || redirectOf(resetToken) };
        return !emailCode.enter(answer);
      } catch (e) {
        const signInFromApp = serverErrorIdFrom(e) === passwordSavedSignInAgainErrorId;
        // The password was saved: nothing failed.
        if (!signInFromApp) console.error('[passflow] password change failed', e);
        setIsError(true);
        const refused = claims != null && claims.registration_continuation === undefined && isSignInRefusedAfterReset(e);
        setErrorMessage(refused ? signInRefusedAfterResetMessage : newPasswordErrorMessage(e));
        setIsPasswordSaved(refused || isPasswordSavedError(e));
        setIsSignInRefused(refused);
        setIsSignInFromApp(signInFromApp);
        return false;
      } finally {
        setIsLoading(false);
      }
    },
    [passflow, issuedAddress, emailCode.enter],
  );

  const reset = () => {
    setIsError(false);
    setErrorMessage('');
    setIsLoading(false);
    setIsPasswordChanged(false);
    setIsPasswordSaved(false);
    setIsSignInFromApp(false);
    setIsSignInRefused(false);
  };

  return {
    fetch,
    isLoading,
    isError,
    error: errorMessage,
    isPasswordChanged,
    isPasswordSaved,
    isSignInFromApp,
    isSignInRefused,
    reset,
    emailCode,
  } as const;
};
