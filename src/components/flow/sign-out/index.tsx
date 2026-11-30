import type { Passflow } from '@passflow/core';
import type { FC } from 'react';
import { LoginScreen } from '@/components/ui';
import { withHydration } from '@/hocs/with-hydration';
import { useSignOut } from '@/hooks/use-sign-out';
import { useSignOutLook } from '@/hooks/use-sign-out-look';
import { getSignOutLoginScreenProps } from './screen';

const urlAppId = (): string | undefined => new URLSearchParams(window.location.search).get('app_id') ?? undefined;

export type SignOutFlowProps = {
  /** The page's own client. A sign-out that succeeds also ends its refresh token and deletes its stored tokens. */
  passflow?: Passflow;
};

/**
 * The sign-out confirmation, mounted by the host app on `/web/signout`.
 *
 * Standalone by design: it needs no PassflowProvider. The signed-in session is the server's cookie, read by the
 * server on both same-origin sign-out requests. The look is that of the info's `app_id`, or of the URL's when the
 * info has no such field. It is read once the info has answered, and the screen never waits for it.
 */
const SignOutFlowScreen: FC<SignOutFlowProps> = ({ passflow }) => {
  const signOut = useSignOut({ passflow });
  const look = useSignOutLook(signOut.info ? (signOut.info.app_id ?? urlAppId()) : undefined);
  const screen = getSignOutLoginScreenProps(signOut);

  return screen ? <LoginScreen {...screen} chrome={{ ...screen.chrome, ...look }} /> : null;
};

export const SignOutFlow = withHydration(SignOutFlowScreen);
