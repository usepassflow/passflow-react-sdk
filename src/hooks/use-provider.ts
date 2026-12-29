import type { PassflowAuthOptions, PassflowFederatedAuthPayload, Providers } from '@passflow/core';
import { useContext } from 'react';
import { HostedFlowContext, PassflowContext, routes } from '@/context';
import type { FederatedLanding } from '@/types';
import { hostedLandingUrl, isValidUrl, readParentChallengeIdFromURL } from '@/utils';
import { handOffScopes } from '@/utils/hand-off';
import { clearInvitationReturn, storeInvitationReturn } from '@/utils/invitation-return';
import { fullRedirectUrl } from '@/utils/redirect-url';
import { useNavigation } from './use-navigation';
import { usePassflow } from './use-passflow';

/** A relative redirect resolves against the page, so only in the browser: on the server it is empty. */
const getFullRedirectUrl = (redirectUrl?: string): string => {
  if (redirectUrl && isValidUrl(redirectUrl)) {
    return redirectUrl;
  }
  if (typeof window === 'undefined') return '';
  return redirectUrl ? fullRedirectUrl(redirectUrl) : '';
};

/**
 * The login page itself as the federated landing: it keeps the code, exchanges it and forwards. No trailing slash and
 * nothing else in the query, because the server refuses anything but this exact shape, an empty `redirectto=` too.
 */
const getLoginPageLandingUrl = (appId: string, redirectUrl?: string): string => {
  if (typeof window === 'undefined') return '';
  const { origin, pathname } = window.location;
  const target = getFullRedirectUrl(redirectUrl);
  const redirectTo = target ? `&redirectto=${encodeURIComponent(target)}` : '';
  return `${origin}${pathname.replace(/\/+$/, '') || '/'}?appid=${encodeURIComponent(appId)}${redirectTo}`;
};

const withoutUndefined = <T extends Record<string, unknown>>(value: T): Partial<T> =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;

export type UseProviderProps = (
  redirectUrl?: string,
  createTenant?: boolean,
  federatedLanding?: FederatedLanding,
) => {
  /** `options` is passed to core as the request's last argument. */
  federatedWithPopup: (provider: Providers, inviteToken?: string, options?: PassflowAuthOptions) => void;
  /** `options` is passed to core as the request's last argument. */
  federatedWithRedirect: (provider: Providers, inviteToken?: string, options?: PassflowAuthOptions) => void;
  /**
   * Starts one SSO connection. `redirectUrl` is the exact landing address, in place of the computed one. `loginHint` is
   * the email address the provider can fill in.
   */
  ssoWithRedirect: (
    connectionId: string,
    start?: { inviteToken?: string; options?: PassflowAuthOptions; redirectUrl?: string; loginHint?: string },
  ) => void;
};

/**
 * Builds the body of a federated or SSO start from the provider's context and the page URL: the redirect, scopes, tenant
 * creation, a Simple-mode state and the URL's parent challenge. The redirects and the native Google sign-in share it.
 * On a page that judges its hosted session, the start always lands on the flow's sign-in page and carries nothing of the
 * hand-off.
 */
export const useStartPayload = (redirectUrl?: string, createTenant?: boolean, federatedLanding: FederatedLanding = 'app') => {
  const context = useContext(PassflowContext);
  const appId = context?.state.appId;
  const flow = useContext(HostedFlowContext);
  const { signInPath = routes.signin.path } = useNavigation();
  const judgesSession = context?.hosted?.pageSession !== undefined;
  const landsOnLoginPage =
    federatedLanding === 'login-page' && Boolean(context?.state.appSettings?.pkce_enabled) && !readParentChallengeIdFromURL();

  // The app's mode as the sign-in form already loaded it: the start must not wait for a settings read. In Simple mode
  // the tokens go back to the app, so they get the scopes it asked for and its state. In SDK mode this sign-in only
  // starts the hosted session, which then issues the app its code, so it uses the sign-in scopes. Unknown is not Simple
  // for the state, which is echoed only in Simple mode.
  const handOff = judgesSession ? undefined : context?.state.handOff;
  const pkceEnabled = context?.state.appSettings?.pkce_enabled;
  const scopes = handOff && pkceEnabled !== true ? handOffScopes(handOff) : context?.state.scopes;

  const redirectAddress = () => {
    if (judgesSession) {
      if (!appId || typeof window === 'undefined') return undefined;
      const place = flow?.place ?? { href: window.location.href, mount: '', signInPath };
      return hostedLandingUrl(appId, flow?.target ?? { kind: 'none' }, place);
    }
    return landsOnLoginPage && appId ? getLoginPageLandingUrl(appId, redirectUrl) : getFullRedirectUrl(redirectUrl);
  };

  const payload = withoutUndefined({
    redirect_url: redirectAddress(),
    scopes,
    create_tenant: createTenant,
    state: pkceEnabled === false ? handOff?.state : undefined,
    parent_challenge_id: readParentChallengeIdFromURL(),
  });

  const startPayload = (inviteToken?: string) =>
    ({ invite_token: inviteToken, ...payload }) as Omit<PassflowFederatedAuthPayload, 'provider'>;

  return startPayload;
};

export const useProvider: UseProviderProps = (redirectUrl, createTenant, federatedLanding = 'app') => {
  const passflow = usePassflow();
  const startPayload = useStartPayload(redirectUrl, createTenant, federatedLanding);
  const context = useContext(PassflowContext);
  const judgesSession = context?.hosted?.pageSession !== undefined;

  // The page is loaded again at the landing, which is where the provider reads this.
  const keepInvitation = (inviteToken: string | undefined, landingUrl: string) => {
    // With PKCE on a return always carries a code: a plain landing there is no return.
    const landing = context?.state.appSettings?.pkce_enabled === false ? landingUrl : undefined;
    if (judgesSession) storeInvitationReturn(inviteToken, landing, passflow.hostedSession?.state);
  };

  const federatedWithPopup = (provider: Providers, inviteToken?: string, options?: PassflowAuthOptions) => {
    if (judgesSession) clearInvitationReturn();
    passflow.federatedAuthWithPopup({ provider, ...startPayload(inviteToken) }, options);
  };
  const federatedWithRedirect = (provider: Providers, inviteToken?: string, options?: PassflowAuthOptions) => {
    const payload = { provider, ...startPayload(inviteToken) };
    keepInvitation(inviteToken, payload.redirect_url);
    passflow.federatedAuthWithRedirect(payload, options);
  };
  const ssoWithRedirect: ReturnType<UseProviderProps>['ssoWithRedirect'] = (connectionId, start = {}) => {
    const computed = startPayload(start.inviteToken);
    const payload = {
      ...computed,
      connection_id: connectionId,
      redirect_url: start.redirectUrl ?? computed.redirect_url,
      ...(start.loginHint && { login_hint: start.loginHint }),
    };
    keepInvitation(start.inviteToken, payload.redirect_url);
    passflow.ssoWithRedirect(payload, start.options);
  };

  return {
    federatedWithPopup,
    federatedWithRedirect,
    ssoWithRedirect,
  };
};
