import { useContext, useLayoutEffect } from 'react';
import type { LoginScreenChrome, LoginScreenState } from '@/components/ui';
import { PassflowContext } from '@/context';
import type { UseEmailCodeStep } from '@/hooks';
import { useFormOnReload } from '@/hooks/use-form-on-reload';

/**
 * The emailed code of a sign-in, also one that a redirect to this page still owes. Null while no code is owed.
 *
 * It gives the screen's props and renders nothing: the caller keeps one `LoginScreen`, so an anti-bot widget on it
 * survives the move from the form to the code.
 */
export const useEmailCodeScreen = (
  emailCode: UseEmailCodeStep,
  onVerified: () => Promise<void>,
): { chrome: Pick<LoginScreenChrome, 'title' | 'subtitle'>; state: LoginScreenState } | null => {
  const hosted = useContext(PassflowContext)?.hosted;
  const landing = hosted?.landing;
  const { step, enter } = emailCode;

  // A redirect that landed here and owes an emailed code: the step opens before the first paint.
  useLayoutEffect(() => {
    if (landing?.kind !== 'email-code') return;
    enter({ email_verification_required: true, challenge_id: landing.challengeId }, { canResend: false });
  }, [landing, enter]);
  useFormOnReload(hosted?.pageSession !== undefined && step.kind === 'code');

  const leave = () => {
    emailCode.cancel();
    hosted?.clearLanding();
  };

  const verify = async (code: string) => {
    if (!(await emailCode.verify(code))) return;
    // The code is spent: the way back to this screen must not open it again.
    hosted?.clearLanding();
    await onVerified();
  };

  const resend = async () => {
    if (await emailCode.resend()) await onVerified();
  };

  switch (step.kind) {
    case 'none':
      return null;
    case 'code':
      return {
        chrome: { title: 'Verify your email', subtitle: 'Enter the code to finish signing in' },
        state: {
          kind: 'email-code',
          message: step.message,
          error: emailCode.error,
          busy: emailCode.isVerifying,
          resend: emailCode.canResend
            ? { restartKey: step.challengeId, busy: emailCode.isResending, onResend: () => void resend() }
            : undefined,
          secondaryAction: { label: 'Use a different account', onClick: leave },
          onSubmit: (code) => void verify(code),
        },
      };
    // The server does not answer a sign-in with a link today; the state is mapped anyway.
    case 'link':
      return {
        chrome: { title: 'Check your email', subtitle: 'Follow the link to finish signing in' },
        state: {
          kind: 'status',
          tone: 'info',
          message: step.message,
          primaryAction: { label: 'Back to sign in', onClick: leave },
        },
      };
  }
};
