export type AuthErrorScope = 'form' | 'identity' | 'password' | 'credentials';

export type AuthUiError = {
  message: string;
  scope: AuthErrorScope;
  /** The request behind this form is gone, so the screen offers a full reload without its parent challenge. */
  startAgain?: boolean;
  /** The account exists: the form offers its sign-in link beside the message. */
  signInInstead?: boolean;
  /** The SSO connection of the person's company: the form offers its login beside the message. */
  connectionId?: string;
};

export type AuthOperation = 'password' | 'passwordless' | 'passkey' | 'security-key' | 'google-native';
/** The operations `useSignIn` and `useSignUp` run: Google's native sign-in has a hook of its own. */
export type CredentialAuthOperation = Exclude<AuthOperation, 'google-native'>;
export type AuthFlow = 'sign-in' | 'sign-up';
