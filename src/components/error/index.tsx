import { type FC, useContext } from 'react';
import { LoginScreen } from '@/components/ui';
import { FlowExitContext, InAppAddressContext } from '@/context';
import { useAppSettings, useNavigation } from '@/hooks';
import { getUrlErrors, inAppPath, isSameOriginPath } from '@/utils';
import { appRefusalMessageFrom } from '@/utils/auth-error';
import { withLoginGateText } from '@/utils/login-gate-text';
import { logoAlt } from '@/utils/logo-alt';

export type TError = {
  goBackRedirectTo: string;
  error?: string;
};

const defaultErrorMessage = 'Something went wrong';

export const ErrorComponent: FC<TError> = ({ error = defaultErrorMessage, goBackRedirectTo }) => {
  const { navigate } = useNavigation();
  const { appSettings, currentStyles, isError, loginAppTheme } = useAppSettings();

  const inAppAddress = useContext(InAppAddressContext);
  const leaveFlowError = useContext(FlowExitContext);

  // The target can come from the request, so this only ever follows a path on this origin. The flow's own full address
  // counts as its path, as it does at the end of a sign-in.
  const handleGoBack = () => {
    const target = inAppAddress && inAppPath(goBackRedirectTo) === inAppAddress.path ? inAppAddress.path : goBackRedirectTo;
    navigate({ to: isSameOriginPath(target) ? target : '/' });
  };

  // Without settings a form throws their error: a refusal in the address still counts, by its id, never its message.
  const refusal = isError ? appRefusalMessageFrom({ id: getUrlErrors().error }) : null;
  const message = refusal ?? (isError ? error : withLoginGateText(error, appSettings));
  if (message === null) return null;

  return (
    <LoginScreen
      chrome={{
        title: '',
        customCss: currentStyles?.custom_css,
        customLogo: currentStyles?.logo_url,
        customLogoAlt: logoAlt(loginAppTheme?.application_name),
        removeBranding: loginAppTheme?.remove_passflow_logo,
      }}
      state={{
        kind: 'general-error',
        message,
        onAction: leaveFlowError ?? handleGoBack,
      }}
    />
  );
};
