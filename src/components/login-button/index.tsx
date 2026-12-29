import type { AuthRedirectOptions } from '@passflow/core';
import { type FC, type ReactElement, type ReactNode, useContext, useState } from 'react';
import { type LoginButtonAppearance, LoginButtonView } from '@/components/ui/login-button';
import { NavigationContext } from '@/context';
import { useAuth } from '@/hooks/use-auth';
import { usePassflow } from '@/hooks/use-passflow';
import { type PassflowUser, useUser } from '@/hooks/use-user';
import { setupErrorMessageFrom, signOutFailedMessage } from '@/utils/auth-error';
import { startHostedSignIn } from '@/utils/hosted-sign-in';

/** What a function child of `LoginButton` receives. */
export type LoginButtonRenderProps = {
  isSignedIn: boolean;
  /** The label the default button would show now: `signInLabel`, or the signed-in label. */
  label: ReactNode;
  user: PassflowUser;
  /** True while the sign-out is in flight; a click then does nothing. */
  busy: boolean;
  /** Why the last click failed, until the next click, or until the user signs in or out. The button shows it too, as an alert beside what you return. */
  error?: string;
};

export type LoginButtonProps = {
  /** Shown while signed out. Default "Sign in". */
  signInLabel?: ReactNode;
  /** Shown while signed in. Default: the user's email, else the phone, else "Sign out". */
  signedInLabel?: (user: PassflowUser) => ReactNode;
  /** Read by assistive technology after the signed-in label, since a click signs out. Default "Sign out". */
  signOutDescription?: string;
  /**
   * Passed to `passflow.authRedirect()` on sign-in. Given, the sign-in is always the hosted one, also in an app that
   * lists a sign-in screen of its own. Without `redirectUrl`, the hosted login returns to the app
   * root, `${origin}/` (the URL to register), and the provider then takes the user back to the page they
   * started on. A `redirectUrl` given here is used, a path as its full address. It must be on the origin of the page with the button:
   * on another origin the landing cannot finish the sign-in, and core sends neither `SignIn` nor `Error` there.
   */
  authRedirectOptions?: AuthRedirectOptions;
  /** After a hosted sign-in: where the hosted login sends the browser once signed out. */
  postLogoutRedirectUri?: string;
  /**
   * Whether a sign-out of a session from a SAML connection with SP-initiated logout also goes to the identity
   * provider to end its session there. Default `true`. Some providers, such as Microsoft Entra ID, then leave the
   * user on their own signed-out page instead of returning to the app; pass `false` to sign out of the app only.
   */
  followSamlLogout?: boolean;
  /** The look of the default button. Default `passflow`; `shadcn` follows the host app's shadcn/ui theme. */
  appearance?: LoginButtonAppearance;
  /**
   * Your own element as the button, in place of the default one. It is cloned
   * with a click handler that first calls its own `onClick`, then signs in or
   * out unless that called `event.preventDefault()`. A child that calls
   * `onClick()` with no event still signs in or out. Its content is kept as it
   * is: no label is injected. While the sign-out is in flight it gets
   * `disabled` and `aria-busy`; otherwise those stay as you passed them. For a
   * label that switches, pass a function that returns the element; it also
   * receives `busy` and `error`.
   */
  children?: ReactElement | ((props: LoginButtonRenderProps) => ReactElement);
};

const defaultSignedInLabel = (user: PassflowUser): ReactNode => user.email ?? user.phone ?? 'Sign out';

/**
 * One button that signs in or out. Signed out, a click opens the sign-in screen
 * that the provider's `screens` lists, and the user then comes back to this
 * page. With no such screen, or with `authRedirectOptions`, it starts the hosted
 * sign-in (`startHostedSignIn()`). Signed in, it shows who is signed in and
 * a click signs out (`useAuth().logout()`), at the identity provider too when the session came from a SAML connection
 * with SP-initiated logout (`followSamlLogout`). It switches on sign-in and
 * sign-out events. A refused sign-out keeps the user signed in and shows an
 * error beside the button.
 *
 * @example
 * ```tsx
 * <LoginButton />
 * <LoginButton appearance='shadcn' postLogoutRedirectUri='https://app.example.com/' />
 * <LoginButton><MyButton>Account</MyButton></LoginButton>
 * <LoginButton>{({ label }) => <MyButton>{label}</MyButton>}</LoginButton>
 * ```
 */
export const LoginButton: FC<LoginButtonProps> = ({
  signInLabel = 'Sign in',
  signedInLabel = defaultSignedInLabel,
  signOutDescription,
  authRedirectOptions,
  postLogoutRedirectUri,
  followSamlLogout = true,
  appearance,
  children,
}) => {
  const passflow = usePassflow();
  const { gate } = useContext(NavigationContext);
  const { isSignedIn, logout } = useAuth();
  const user = useUser();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string>();
  // An error is about the session it was shown for.
  const [errorSession, setErrorSession] = useState(isSignedIn);
  if (errorSession !== isSignedIn) {
    setErrorSession(isSignedIn);
    setError(undefined);
  }

  const label = isSignedIn ? signedInLabel(user) : signInLabel;

  const handleClick = () => {
    if (signingOut) return;
    setError(undefined);
    if (!isSignedIn && gate?.goToSignIn && !authRedirectOptions) {
      gate.goToSignIn();
      return;
    }
    if (!isSignedIn) {
      // Any failure but a setup error is reported only by core's Error event.
      const start = authRedirectOptions ? undefined : gate?.startHosted?.();
      (start ?? startHostedSignIn(passflow, authRedirectOptions)).catch((e) => setError(setupErrorMessageFrom(e) ?? undefined));
      return;
    }
    setSigningOut(true);
    logout({ ...(postLogoutRedirectUri ? { postLogoutRedirectUri } : {}), followSamlLogout })
      .catch((e) => setError(setupErrorMessageFrom(e) ?? signOutFailedMessage))
      .finally(() => setSigningOut(false));
  };

  return (
    <LoginButtonView
      state={signingOut ? 'signing-out' : isSignedIn ? 'signed-in' : 'signed-out'}
      label={label}
      // Once signed out, the button says "Sign in" while the page still leaves.
      signOutDescription={isSignedIn ? signOutDescription : ''}
      appearance={appearance}
      error={error}
      onClick={handleClick}
    >
      {typeof children === 'function' ? children({ isSignedIn, label, user, busy: signingOut, error }) : children}
    </LoginButtonView>
  );
};
