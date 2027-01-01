/* eslint-disable no-nested-ternary */
import * as Yup from 'yup';
import { LoginScreen } from '@/components/ui';
import { withHydration } from '@/hocs/with-hydration';
import { useAntiBot, useAppSettings, useForgotPassword } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import '@/styles/index.css';
import type { PassflowSendPasswordResetEmailPayload } from '@passflow/core';
import { useUrlParams, verificationLinkErrorMessage } from '@/utils';

const searchParamsForgotPasswordSuccessSchema = Yup.object().shape({
  identity: Yup.string().oneOf(['email', 'phone', 'username']).required(),
  identityValue: Yup.string().required(),
  redirectUrl: Yup.string().nullable(),
});

const ForgotPasswordSuccessScreen = () => {
  const { appSettings } = useAppSettings();
  const chrome = useLoginChrome();
  const { fetch: refetch, isLoading, isError, error } = useForgotPassword();
  // The resend sends the reset email again, which the server can ask a human check for.
  const antiBot = useAntiBot(appSettings);
  const { get } = useUrlParams();

  const params = {
    identity: get('email') ? 'email' : get('phone') ? 'phone' : get('username') ? 'username' : null,
    identityValue: get('email') || get('phone') || get('username') || null,
    redirectUrl: get('redirect_url'),
  };

  try {
    searchParamsForgotPasswordSuccessSchema.validateSync(params, { abortEarly: false });
  } catch (error) {
    const fields = (error as Yup.ValidationError).inner?.map(({ path }) => path);
    console.error('[passflow] invalid password-reset confirmation link', fields);
    throw new Error(verificationLinkErrorMessage);
  }

  const onClickResendHandler = async () => {
    const resendPayload = {
      ...(params.identity === 'email' ? { email: params.identityValue } : undefined),
      ...(params.identity === 'phone' ? { phone: params.identityValue } : undefined),
      ...(params.identity === 'username' ? { username: params.identityValue } : undefined),
      ...(params.redirectUrl ? { redirect_url: params.redirectUrl } : {}),
    };

    await refetch(resendPayload as PassflowSendPasswordResetEmailPayload);
  };

  const recipient = params.identity === 'username' ? `the email address for ${params.identityValue}` : params.identityValue;

  return (
    <LoginScreen
      chrome={{ ...chrome, title: `Check your ${params.identity === 'phone' ? 'phone' : 'email'}` }}
      state={{
        kind: 'status',
        tone: 'info',
        message: `We sent a link to ${recipient}. Open it to reset your password.`,
        error: isError ? error : null,
        primaryAction: {
          label: isLoading ? 'Sending…' : `Resend ${params.identity === 'phone' ? 'SMS' : 'email'}`,
          busy: isLoading,
          onClick: () => void onClickResendHandler(),
        },
      }}
      antiBot={antiBot}
    />
  );
};

export const ForgotPasswordSuccess = withHydration(ForgotPasswordSuccessScreen);
