import type { FC } from 'react';
import { PushApprovalFlow } from '@/components/flow/push-approval';
import { AccountRecovery, ForgotPassword, InvitationJoin, ResetPassword, SignIn, SignUp } from '@/components/form';

/**
 * What every screen component gets. A null path: that flow is disabled, show no link. A router's own `<Link>` to a path
 * works in browsers with the Navigation API; a plain `<a href>` works in all.
 */
export type PassflowScreenProps = {
  /** Where a sign-in ends when no page was asked for: a full address. */
  redirectUrl: string;
  /** The domain passkeys belong to. */
  relyingPartyId?: string;
  signInPath: string;
  signUpPath: string | null;
  forgotPasswordPath: string | null;
  forgotPasswordSuccessPath: string;
  accountRecoveryPath: string | null;
  verifyOTPPath: string;
  verifyMagicLinkPath: string;
  twoFactorVerifyPath: string;
};

// Not `ComponentType`: with the React 18 types, its `propTypes` refuse a component whose props are optional.
type ScreenComponent = (props: PassflowScreenProps) => ReturnType<FC>;

/**
 * A screen the app shows itself. Define `component` outside a render: one written inline is a new form on each render of
 * the app, and what was typed is lost. `route` is its whole address, without `pathPrefix`. Default: the address the
 * server has for the flow, else the flow's own.
 */
export type PassflowScreen = { component: ScreenComponent; route?: `/${string}` };

/**
 * For each flow, who shows it: a screen in the app, Passflow's hosted page (`'redirect'`), or nobody (`'disabled'`: no
 * address and no link in our screens). A flow that is not listed is where the app's settings on the server have it, and
 * on the hosted page when they do not say. With `signInRequired={false}` a list is the whole list, see the provider's
 * `screens`. The server decides what the hosted page offers. With `signIn` in the app, list `signUp`, `forgotPassword`, `resetPassword` and `invitation` too: the hosted
 * page signs the user in there, and the app would ask for the password again. `pushApproval` has no hosted page: when
 * neither the list nor the server has it, the app does not serve it.
 */
export type PassflowScreens = {
  signIn?: PassflowScreen | 'redirect';
  signUp?: PassflowScreen | 'redirect' | 'disabled';
  forgotPassword?: PassflowScreen | 'redirect' | 'disabled';
  resetPassword?: PassflowScreen | 'redirect' | 'disabled';
  invitation?: PassflowScreen | 'redirect' | 'disabled';
  /** For a person who cannot log in. Our sign-in links to it when the app's settings on the server offer a way. */
  accountRecovery?: PassflowScreen | 'redirect' | 'disabled';
  /** Its component gets no props: approving is no part of a sign-in on this page. */
  pushApproval?: { component: FC; route?: PassflowScreen['route'] } | 'disabled';
};

/** All of our screens, for an app that shows every flow itself. */
export const passflowScreens = {
  signIn: { component: SignIn },
  signUp: { component: SignUp },
  forgotPassword: { component: ForgotPassword },
  resetPassword: { component: ResetPassword },
  invitation: { component: InvitationJoin },
  accountRecovery: { component: AccountRecovery },
  pushApproval: { component: PushApprovalFlow },
} satisfies PassflowScreens;
