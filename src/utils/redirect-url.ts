export type RedirectUrlProps = {
  /** Where the sign-in ends. A full address must be one of the app's redirect URLs. */
  redirectUrl?: string;
  /** @deprecated Use `redirectUrl`, which wins when both are given. */
  successAuthRedirect?: string;
};

/** The one place that knows the old name: public components call it first, and the code below them sees `redirectUrl` only. */
export const redirectUrlOf = ({ redirectUrl, successAuthRedirect }: RedirectUrlProps): string | undefined =>
  redirectUrl ?? successAuthRedirect;
