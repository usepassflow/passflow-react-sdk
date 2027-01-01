import { createContext } from 'react';

export type NavigateOptions = {
  to: string;
  search?: string;
  replace?: boolean;
  /** Set by a form that opens the next screen, so that screen can go back to it. */
  fromForm?: boolean;
  /** Go back to the form that opened this screen. `to` is for a screen that no form opened. */
  backToForm?: boolean;
  /** `to` is an address of the page, not of the flow: a flow with a hash or memory history loads it. */
  isPageAddress?: boolean;
};

export type RouterType = 'default' | 'react-router' | 'tanstack-router' | 'wouter';

export type NavigateFunction = (options: NavigateOptions) => void;

/** `tokens-in-url`: a non-PKCE return that the server already sent to this page, so it has nowhere further to go. */
export type FederatedLandingOutcome = 'signed-in' | 'tokens-in-url' | 'failed';

export type NavigationContextType = {
  navigate: NavigateFunction;
  setNavigate: (navigate: NavigateFunction | null) => void;
  router: RouterType;
  /**
   * Where a sign-in that owes its second factor is sent when it lands on a
   * page outside the forms (a federated redirect carrying `#tfa_token=`).
   * `PassflowProvider` resolves it: a mounted `PassflowFlow` registers its own
   * (prefixed) route, else the provider's `twoFactorVerifyPath` prop, else
   * the step in the provider's `screens`, else
   * `routes.two_factor_verify.path`.
   */
  twoFactorVerifyPath?: string;
  /** Registers the 2FA route of a mounted flow; `null` withdraws it. */
  setTwoFactorVerifyPath?: (path: string | null) => void;
  /** The sign-in page: a sign-in whose target is this page has nowhere to go. A mounted `PassflowFlow` registers its own. */
  signInPath?: string;
  /** Registers the sign-in page of a mounted flow; `null` withdraws it. */
  setSignInPath?: (path: string | null) => void;
  /** How a PKCE federated redirect that landed on this page ended. A second factor owed is not an outcome here. */
  federatedLandingOutcome?: FederatedLandingOutcome;
  /** The text of a `failed` outcome when the app is not set up for this page; other failures have none. */
  federatedLandingError?: string;
  /** Forgets that outcome, so a flow left after a failed landing can start again. */
  clearLandingOutcome?: () => void;
  /** Set only while the provider answers the addresses of the flows itself. */
  gate?: {
    /** The path its screens are under. */
    pathPrefix: string;
    /** The invitation screen of the app. Set only when the app shows one. */
    invitationPath?: string;
    /** Where a person invited to the app ends. Set only when both the invitation and the sign-in are hosted. */
    invitationCallback?: string;
    /** Where a sign-in ends when no page was asked for: a full address. */
    redirectUrl: string;
    /** The page the signed-out visitor asked for. It is forgotten once read. */
    takeAskedPage: () => string | undefined;
    /** Shows the sign-in form although somebody is signed in. */
    signInAgain: () => void;
    /** Remembers this page and opens the app's own sign-in screen. Set only when the app has one. */
    goToSignIn?: () => void;
    /**
     * Remembers this page and goes to the hosted sign-in page. Set only when signed-out users go there. `maxAge: 0` asks
     * that page for a new login, `acrValues` for its level.
     */
    startHosted?: (fresh?: { maxAge: 0; acrValues?: string }) => Promise<void>;
  };
};

export const defaultNavigate: NavigateFunction = ({ to, search, replace }) => {
  const searchParam = search ? (search.startsWith('?') ? search : `?${search}`) : '';
  if (replace) {
    window.location.replace(`${to}${searchParam}`);
  } else {
    window.location.href = `${to}${searchParam}`;
  }
};

export const NavigationContext = createContext<NavigationContextType>({
  navigate: defaultNavigate,
  setNavigate: () => undefined,
  router: 'default',
});
