/* eslint-disable no-nested-ternary */
/* eslint-disable complexity */
import * as Yup from 'yup';
import { AntiBotCheck, Button } from '@/components/ui';
import { withHydration } from '@/hocs/with-hydration';
import { useAntiBot, useAppSettings, useForgotPassword } from '@/hooks';
import { Wrapper } from '../wrapper';
import '@/styles/index.css';
import type { PassflowSendPasswordResetEmailPayload } from '@passflow/core';
import { useUrlParams, verificationLinkErrorMessage } from '@/utils';

const searchParamsForgotPasswordSuccessSchema = Yup.object().shape({
  identity: Yup.string().oneOf(['email', 'phone', 'username']).required(),
  identityValue: Yup.string().required(),
  redirectUrl: Yup.string().nullable(),
});

const ForgotPasswordSuccessScreen = () => {
  const { appSettings, currentStyles, loginAppTheme } = useAppSettings();
  const { fetch: refetch } = useForgotPassword();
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
    console.error('[passflow] invalid password-reset confirmation link', error);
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

  return (
    <Wrapper
      title={`Check your ${params.identity === 'phone' ? 'phone' : 'email'}`}
      className='passflow-forgot-password-success-wrapper'
      customCss={currentStyles?.custom_css}
      customLogo={currentStyles?.logo_url}
      removeBranding={loginAppTheme?.remove_passflow_logo}
    >
      <div className='passflow-forgot-password-success-container'>
        <p className='passflow-forgot-password-success-text'>
          We sent a link to{' '}
          {params.identity === 'phone'
            ? 'phone number'
            : params.identity === 'email'
              ? 'email address'
              : 'the email address for'}{' '}
          <strong className='passflow-forgot-password-success-text--strong'>{params.identityValue}</strong>. Click the link to
          reset your password.
        </p>
        <Button
          size='big'
          variant='secondary'
          type='button'
          className='passflow-button-resend-reset-password'
          // eslint-disable-next-line @typescript-eslint/no-misused-promises
          onClick={onClickResendHandler}
        >
          Resend {params.identity === 'phone' ? 'SMS' : 'email'}
        </Button>
        {antiBot ? <AntiBotCheck {...antiBot} /> : null}
      </div>
    </Wrapper>
  );
};

export const ForgotPasswordSuccess = withHydration(ForgotPasswordSuccessScreen);
