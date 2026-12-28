import { type FlowScreen, matchScreen, normalizePrefix, type RouteTable } from '@/components/flow/passflow/flow-router';
import { routes } from '@/context';
import type { PassflowScreen, PassflowScreens } from './screens';

export type ScreenFlow = keyof PassflowScreens;
/** The flows with a hosted page. */
export type HostedPageFlow = Exclude<ScreenFlow, 'pushApproval'>;

type ServedFlow = { kind: 'screen'; path: string; component: PassflowScreen['component'] } | { kind: 'redirect'; path: string };
type ResolvedFlow = ServedFlow | { kind: 'disabled' };

export type ResolvedScreens = {
  /** What the default addresses start with, encoded as in the address of the page. */
  pathPrefix: string;
  flows: { signIn: ServedFlow } & Record<Exclude<ScreenFlow, 'signIn'>, ResolvedFlow>;
  /** Every address the provider answers. */
  routes: RouteTable;
};

const SCREENS: Record<ScreenFlow, FlowScreen> = {
  signIn: 'signin',
  signUp: 'signup',
  forgotPassword: 'forgot_password',
  resetPassword: 'reset_password',
  invitation: 'invitation',
  pushApproval: 'push_approval',
};

/** The rest of a sign-in that started in the app: it stays in the app. */
const STEPS = [
  'verify_otp',
  'verify_magic_link',
  'two_factor_verify',
  'two_factor_setup',
  'two_factor_setup_magic_link',
] as const satisfies FlowScreen[];

/** As the browser writes it in the address of the page. */
const encodedPath = (path: string) => new URL(path, 'http://localhost').pathname;

/** The flow a screen belongs to. Undefined for a step. */
export const flowOf = (screen: FlowScreen): ScreenFlow | undefined =>
  (Object.keys(SCREENS) as ScreenFlow[]).find((flow) => SCREENS[flow] === screen);

/** The one place that reads the `screens` list. */
export const resolveScreens = (screens: PassflowScreens = {}, pathPrefix?: string): ResolvedScreens => {
  const prefix = normalizePrefix(encodedPath(normalizePrefix(pathPrefix)));
  const addressOf = (screen: FlowScreen) => `${prefix}${routes[screen].path}`;
  const served = (flow: ScreenFlow, value: PassflowScreen | 'redirect' = 'redirect'): ServedFlow => {
    const path = addressOf(SCREENS[flow]);
    if (value === 'redirect') return { kind: 'redirect', path };
    return { kind: 'screen', component: value.component, path: value.route ? encodedPath(value.route) : path };
  };
  const resolved = (flow: ScreenFlow, value?: PassflowScreen | 'redirect' | 'disabled'): ResolvedFlow =>
    value === 'disabled' ? { kind: 'disabled' } : served(flow, value);

  const flows: ResolvedScreens['flows'] = {
    signIn: served('signIn', screens.signIn),
    signUp: resolved('signUp', screens.signUp),
    forgotPassword: resolved('forgotPassword', screens.forgotPassword),
    resetPassword: resolved('resetPassword', screens.resetPassword),
    invitation: resolved('invitation', screens.invitation),
    pushApproval: resolved('pushApproval', screens.pushApproval ?? 'disabled'),
  };

  const table: RouteTable = {};
  for (const flow of Object.keys(SCREENS) as ScreenFlow[]) {
    const target = flows[flow];
    if (target.kind !== 'disabled') table[SCREENS[flow]] = target.path;
  }
  if ([flows.signIn, flows.signUp, flows.resetPassword, flows.invitation].some(({ kind }) => kind === 'screen')) {
    for (const step of STEPS) table[step] = addressOf(step);
  }
  if (flows.forgotPassword.kind === 'screen') table.forgot_password_success = addressOf('forgot_password_success');
  return { pathPrefix: prefix, flows, routes: table };
};

/** The screen or hosted page at an address, or null when the address is the app's. */
export const matchAddress = (pathname: string, { routes: table }: ResolvedScreens) => matchScreen(pathname, '', table);

/** Whether a sign-in may return to this address. A step of a sign-in is no page of the app, also when nobody serves it. */
export const isAppPage = (pathname: string, screens: ResolvedScreens): boolean => {
  if (matchAddress(pathname, screens)) return false;
  const unlisted = matchScreen(pathname, screens.pathPrefix);
  return !unlisted || flowOf(unlisted.screen) !== undefined;
};
