import type { FC } from 'react';
import { LoginScreen } from '@/components/ui';
import { withHydration } from '@/hocs/with-hydration';
import { useSignOut } from '@/hooks/use-sign-out';
import { getSignOutLoginScreenProps } from './screen';

/**
 * The sign-out confirmation, mounted by the host app on `/web/signout`.
 *
 * Standalone by design: it needs no PassflowProvider. The signed-in session is the server's cookie, read by the
 * server on both same-origin requests, so there is no SDK client and no token to hold here.
 */
const SignOutFlowScreen: FC = () => {
  const signOut = useSignOut();
  const screen = getSignOutLoginScreenProps(signOut);

  return screen ? <LoginScreen {...screen} /> : null;
};

export const SignOutFlow = withHydration(SignOutFlowScreen);
