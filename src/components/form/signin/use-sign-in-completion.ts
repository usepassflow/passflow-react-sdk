import { hasFollowedOIDCRedirect, readParentChallengeIdFromURL } from '@/components/provider/passflow-provider';
import { useSearchSource } from '@/context';
import { useNavigation, usePassflow, useSignInEnding } from '@/hooks';
import { routeToSecondFactor } from '@/utils';

const oidcLayerOwnsRedirect = (): boolean => {
  if (hasFollowedOIDCRedirect()) return true;
  if (readParentChallengeIdFromURL()) {
    console.error(
      '[passflow] login took the legacy token path while parent_challenge_id is present on the URL — the OIDC interceptor did not engage and the RP redirect will not happen',
    );
  }
  return false;
};

/** What follows a sign-in the server accepted: the second factor it may still owe, then its end. */
export const useSignInCompletion = (
  redirectUrl: string | undefined,
  appDefault: string | null | undefined,
  twoFactorVerifyPath: string,
) => {
  const passflow = usePassflow();
  const { navigate } = useNavigation();
  const searchSource = useSearchSource();
  const { finishSignIn, ...ending } = useSignInEnding();

  // `requested` is the server's own target when the answer names one, as a passwordless completion does.
  const completeSignIn = async (requested: string | undefined = redirectUrl) => {
    if (routeToSecondFactor(passflow, navigate, twoFactorVerifyPath, searchSource.read())) return;
    if (oidcLayerOwnsRedirect()) return;
    await finishSignIn(requested, appDefault);
  };

  return { ...ending, completeSignIn };
};
