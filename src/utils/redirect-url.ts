import { isSameOriginPath } from './is-sign-in-page';

export type RedirectUrlProps = {
  /** Where the sign-in ends. A full address must be one of the app's redirect URLs. */
  redirectUrl?: string;
  /** @deprecated Use `redirectUrl`, which wins when both are given. */
  successAuthRedirect?: string;
};

/** The one place that knows the old name: public components call it first, and the code below them sees `redirectUrl` only. */
export const redirectUrlOf = ({ redirectUrl, successAuthRedirect }: RedirectUrlProps): string | undefined =>
  redirectUrl ?? successAuthRedirect;

/** What the server gets for a `redirectUrl`: it takes only full addresses, so a path becomes one on this page's origin. */
export const fullRedirectUrl = (redirectUrl: string): string =>
  redirectUrl && isSameOriginPath(redirectUrl) ? new URL(redirectUrl, window.location.origin).href : redirectUrl;

/** The payload with its `redirect_url` as the server takes it. */
export const withFullRedirect = <T extends { redirect_url?: string }>(payload: T): T =>
  payload.redirect_url ? { ...payload, redirect_url: fullRedirectUrl(payload.redirect_url) } : payload;
