import {
  type FlowLocation,
  type FlowScreen,
  matchScreen,
  normalizePrefix,
  type RouteTable,
} from '@/components/flow/passflow/flow-router';
import { routes } from '@/context';
import { readRecoveryLink, recoveryFragment, withoutRecoveryLink } from '@/utils/recovery-link';
import { type ServerScreens, serverAddressOf } from '@/utils/server-screens';
import { isValidUrl } from '@/utils/validate-url';
import type { PassflowScreen, PassflowScreens } from './screens';

export type ScreenFlow = keyof PassflowScreens;
/** The flows with a hosted page. */
export type HostedPageFlow = Exclude<ScreenFlow, 'pushApproval'>;

type ServedFlow =
  | {
      kind: 'screen';
      path: string;
      /** Undefined for our own screen, which the flow renders itself. */
      component?: PassflowScreen['component'];
      /** The server sends a browser with a sign-in request to this very screen. */
      isServerAddress?: true;
      /** The server's address when it is a hash route. A page that loads there moves to `path`. */
      hashRoute?: string;
    }
  | { kind: 'redirect'; path: string }
  /** Neither the app nor the hosted page shows it. */
  | { kind: 'missing'; path: string };
type ResolvedFlow = ServedFlow | { kind: 'disabled' };

export type ResolvedScreens = {
  /** What the default addresses start with, encoded as in the address of the page. */
  pathPrefix: string;
  /** Where a sign-in ends when the app names no page. */
  home: string;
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
  accountRecovery: 'account_recovery',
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

/** A hash route as it is compared: a slash at the end of the page's path says nothing. */
const hashAddress = (pathname: string, hash: string) => `${normalizePrefix(pathname)}${hash}`;

/**
 * The one place that merges the `screens` list with the server's, flow by flow: the list wins. `server` is undefined for
 * an older server, and while its answer is not there. When the server names another origin than this page's, its paths
 * are used on this page.
 */
export const resolveScreens = (
  screens: PassflowScreens = {},
  pathPrefix?: string,
  server?: ServerScreens,
  pageOrigin?: string,
): ResolvedScreens => {
  const ownPrefix = normalizePrefix(encodedPath(normalizePrefix(pathPrefix)));
  const base = server?.base_url && isValidUrl(server.base_url) ? new URL(server.base_url) : undefined;
  const basePath = normalizePrefix(base?.pathname);
  const isHere = base !== undefined && base.origin === pageOrigin;
  const hasSteps = [
    server?.sign_in,
    server?.sign_up,
    server?.forgot_password,
    server?.reset_password,
    server?.invitation,
    server?.recovery,
  ].some(Boolean);
  const prefix = pathPrefix === undefined && hasSteps ? basePath : ownPrefix;
  const addressOf = (screen: FlowScreen) => `${prefix}${routes[screen].path}`;

  const placedByServer = (flow: ScreenFlow) => {
    const address = server && serverAddressOf(server, flow);
    if (!address) return undefined;
    const { pathname, hash } = new URL(address, 'http://localhost');
    return hash ? { path: addressOf(SCREENS[flow]), hashRoute: hashAddress(pathname, hash) } : { path: pathname };
  };

  const served = (flow: ScreenFlow, value?: PassflowScreen | 'redirect'): ServedFlow => {
    const ownPath = `${ownPrefix}${routes[SCREENS[flow]].path}`;
    if (value === 'redirect') return { kind: 'redirect', path: ownPath };
    const placed = placedByServer(flow);
    if (!value && !placed) {
      return { kind: server?.hosted_login === false ? 'missing' : 'redirect', path: addressOf(SCREENS[flow]) };
    }
    const place = value?.route ? { path: encodedPath(value.route) } : (placed ?? { path: ownPath });
    return {
      kind: 'screen',
      component: value?.component,
      ...place,
      ...(isHere && place.path === placed?.path && { isServerAddress: true }),
    };
  };
  const resolved = (flow: ScreenFlow, value?: PassflowScreen | 'redirect' | 'disabled'): ResolvedFlow =>
    value === 'disabled' ? { kind: 'disabled' } : served(flow, value);

  const flows: ResolvedScreens['flows'] = {
    signIn: served('signIn', screens.signIn),
    signUp: resolved('signUp', screens.signUp),
    forgotPassword: resolved('forgotPassword', screens.forgotPassword),
    resetPassword: resolved('resetPassword', screens.resetPassword),
    invitation: resolved('invitation', screens.invitation),
    accountRecovery: resolved('accountRecovery', screens.accountRecovery),
    pushApproval: resolved('pushApproval', screens.pushApproval ?? (server?.push_approval ? undefined : 'disabled')),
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
  return { pathPrefix: prefix, home: isHere ? `${basePath}/` : '/', flows, routes: table };
};

/** The screen or hosted page at an address, or null when the address is the app's. */
export const matchAddress = (pathname: string, { routes: table }: ResolvedScreens) => matchScreen(pathname, '', table);

/**
 * Where a page that loaded at the hash route of a screen moves: the screen's plain address, with the same query. The
 * administrator's recovery link stays in the fragment, which reaches no server.
 */
export const hashRouteTarget = (
  { pathname, search }: FlowLocation,
  hash: string,
  { flows }: ResolvedScreens,
): FlowLocation | undefined => {
  const address = hashAddress(pathname, hash);
  for (const flow of Object.values(flows)) {
    if (flow.kind !== 'screen' || !flow.hashRoute || !address.startsWith(flow.hashRoute)) continue;
    const rest = address.slice(flow.hashRoute.length);
    if (rest && !/^[?&]/.test(rest)) continue;
    const pairs = [search.slice(1), rest.slice(1)].filter(Boolean).join('&');
    const query = pairs && `?${pairs}`;
    return {
      pathname: flow.path,
      search: withoutRecoveryLink(query),
      hash: recoveryFragment(readRecoveryLink(query, '')),
    };
  }
  return undefined;
};

/** Whether a sign-in may return to this address. A step of a sign-in is no page of the app, also when nobody serves it. */
export const isAppPage = (pathname: string, screens: ResolvedScreens): boolean => {
  if (matchAddress(pathname, screens)) return false;
  const unlisted = matchScreen(pathname, screens.pathPrefix);
  return !unlisted || flowOf(unlisted.screen) !== undefined;
};
