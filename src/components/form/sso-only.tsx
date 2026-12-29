import { type FC, useContext, useEffect } from 'react';
import { PassflowContext, routes, useSearchSource } from '@/context';
import { useNavigation } from '@/hooks';
import { withPromptLogin } from '@/utils';
import { ssoOf } from '@/utils/sso';

/**
 * A form that an app with SSO only does not have: its page gives way to the sign-in form, with the search it came with.
 * The form reads the settings itself, so it is mounted before they are known, and must show no field until then.
 */
export const withSignInWhenSsoOnly = <P extends { signInPath?: string }>(Form: FC<P>): FC<P> => {
  const SsoOnlyGuard: FC<P> = (props) => {
    const { signInPath = routes.signin.path } = props;
    const context = useContext(PassflowContext);
    const { navigate } = useNavigation();
    const searchSource = useSearchSource();
    const judgesSession = context?.hosted?.pageSession !== undefined;
    const { isOnly } = ssoOf(context?.state.appSettings);

    useEffect(() => {
      if (!isOnly) return;
      const search = searchSource.read();
      // On a page that judges the hosted session an older live session must not finish there.
      navigate({ to: signInPath, search: judgesSession ? withPromptLogin(search) : search, replace: true });
    }, [isOnly, judgesSession, navigate, searchSource, signInPath]);

    return isOnly ? null : <Form {...props} />;
  };
  return SsoOnlyGuard;
};
