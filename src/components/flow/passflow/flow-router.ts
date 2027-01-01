/**
 * The flow's own router: no router library. PassflowFlow has a fixed set of
 * screens, one path parameter (`:token`) and search params, so it matches paths
 * itself and keeps one of three histories, or takes the location from the host.
 *
 * Browser history is the default and works on its own or inside a host router
 * (React Router, TanStack Router, Wouter): the flow moves the URL with
 * `history.pushState` and then fires `popstate`, the event every browser-history
 * router listens to, so the host's location follows. Back and Forward reach the
 * flow through the same event.
 */
import { type NavigateFunction, type NavigateOptions, routes } from '@/context';
import { urlCarriesAccessToken, urlCarriesEmailChallenge, urlCarriesTwoFactorToken } from '@/utils/second-factor';
import { undefinedOnCatch } from '@/utils/undefined-on-catch';
import { invitedEntriesBehind } from '@/utils/used-invitation';

export { isUnderPrefix } from '@/utils/is-under-prefix';

export type FlowLocation = { pathname: string; search: string; hash?: string };
/** `fromForm`: a form opens the next screen. The flow's own histories remember it for `backToForm`; an app can ignore it. */
export type FlowNavigateOptions = { replace: boolean; fromForm?: boolean };
export type FlowNavigate = (location: FlowLocation, options: FlowNavigateOptions) => void;

export type FlowHistory = {
  /** The current location. Returns the same object until the location changes. */
  read: () => FlowLocation;
  subscribe: (listener: () => void) => () => void;
  navigate: FlowNavigate;
  /** Goes back to the form that opened the current screen. `false`: no form of this flow did, and nothing moved. */
  backToForm: () => boolean;
};

/** The screens PassflowFlow renders, keyed as in `routes`. */
export const FLOW_SCREENS = [
  'signin',
  'signup',
  'verify_otp',
  'verify_magic_link',
  'forgot_password',
  'forgot_password_success',
  'reset_password',
  'account_recovery',
  'invitation',
  'two_factor_verify',
  'two_factor_setup',
  'two_factor_setup_magic_link',
  'push_approval',
] as const satisfies readonly (keyof typeof routes)[];

type ListedScreen = (typeof FLOW_SCREENS)[number];

/** `sso_login`, a company's login page, exists on the hosted login only: in an app its path stays the app's own. */
export type FlowScreen = ListedScreen | 'sso_login';

export type FlowMatch = { screen: FlowScreen; params: Record<string, string> };

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `/two-factor-setup-magic-link/:token` → a pattern for the path's segments, capturing params. */
const patternSource = (path: string) =>
  path
    .split('/')
    .map((segment) => (segment.startsWith(':') ? '([^/]+)' : escapeRegExp(segment)))
    .join('/');

const paramNames = (path: string) =>
  path
    .split('/')
    .filter((segment) => segment.startsWith(':'))
    .map((segment) => segment.slice(1));

/** The address of each screen. One that is not there is not served. */
export type RouteTable = Partial<Record<FlowScreen, string>>;

const DEFAULT_ROUTES: RouteTable = Object.fromEntries(FLOW_SCREENS.map((screen) => [screen, routes[screen].path]));

export const HOSTED_ROUTES: RouteTable = { ...DEFAULT_ROUTES, sso_login: routes.sso_login.path };

/** Longest first, so `/forgot-password/success` wins over `/forgot-password`. */
const byLength = (table: RouteTable) =>
  (Object.entries(table) as [FlowScreen, string][]).sort(([, a], [, b]) => b.length - a.length);

const decode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/** `'/auth/'` → `'/auth'`, `'auth'` → `'/auth'`, `'/'` or `''` → `''`. */
export const normalizePrefix = (prefix: string | undefined): string => {
  const trimmed = (prefix ?? '').replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}` : '';
};

const trimTrailingSlash = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname);

/** The screen at `pathname` under `prefix`, or null when the path is not one of the flow's screens. */
export const matchScreen = (pathname: string, prefix: string, table: RouteTable = DEFAULT_ROUTES): FlowMatch | null => {
  const path = trimTrailingSlash(pathname);
  for (const [screen, address] of byLength(table)) {
    const route = trimTrailingSlash(address);
    const match = new RegExp(`^${escapeRegExp(prefix)}${patternSource(route)}$`).exec(path);
    if (match) {
      const names = paramNames(route);
      return { screen, params: Object.fromEntries(names.map((name, index) => [name, decode(match[index + 1] ?? '')])) };
    }
  }
  return null;
};

/**
 * Where the flow is mounted, worked out from the first URL it sees: the part in
 * front of a screen path (`/auth/signin` → `/auth`), or the whole path when it
 * names no screen (`/auth` → `/auth`, `/` → `''`).
 */
export const detectPrefix = (pathname: string): string => {
  const path = trimTrailingSlash(pathname);
  for (const [, address] of byLength(DEFAULT_ROUTES)) {
    const match = new RegExp(`^(.*?)${patternSource(address)}$`).exec(path);
    if (match) return normalizePrefix(match[1]);
  }
  return normalizePrefix(path);
};

/** The absolute path of a screen under `prefix`; `params` fill `:name` segments. */
export const screenPath = (screen: FlowScreen, prefix: string, params: Record<string, string> = {}): string =>
  `${prefix}${routes[screen].path.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(params[name] ?? ''))}`;

/** The company's login page a visit belongs to: the one at the address, or the one a second factor came from. */
export const ssoPathOf = ({ pathname, search }: FlowLocation, prefix: string): string | undefined => {
  let match = matchScreen(pathname, prefix, HOSTED_ROUTES);
  if (match?.screen === 'two_factor_verify') {
    const target = undefinedOnCatch((address: string) => new URL(address))(new URLSearchParams(search).get('redirectto') ?? '');
    match = target?.origin === window.location.origin ? matchScreen(target.pathname, prefix, HOSTED_ROUTES) : null;
  }
  return match?.screen === 'sso_login' ? screenPath('sso_login', prefix, match.params) : undefined;
};

export const withQuestionMark = (search: string) => (search && !search.startsWith('?') ? `?${search}` : search);

/** Where a `navigate` call leads. `to` can carry a query and a fragment of its own. */
export const navigateTarget = ({ to, search = '' }: NavigateOptions): FlowLocation => {
  const hashAt = to.indexOf('#');
  const hash = hashAt >= 0 ? to.slice(hashAt) : '';
  const target = hashAt >= 0 ? to.slice(0, hashAt) : to;
  const queryAt = target.indexOf('?');
  const pathname = queryAt >= 0 ? target.slice(0, queryAt) : target;
  const query = search || (queryAt >= 0 ? target.slice(queryAt) : '');
  return { pathname, search: withQuestionMark(query), ...(hash ? { hash } : {}) };
};

/** The provider's `navigate` when no flow is mounted to register its own: it moves the address with no page load. */
export const navigateThrough =
  (history: FlowHistory): NavigateFunction =>
  (options) => {
    const { replace = false, fromForm, backToForm } = options;
    if (backToForm && history.backToForm()) return;
    history.navigate(navigateTarget(options), { replace, fromForm });
  };

/** Keeps `read` stable between changes, as `useSyncExternalStore` requires. */
const cached = (compute: () => FlowLocation) => {
  let last: FlowLocation | null = null;
  return () => {
    const next = compute();
    if (!last || last.pathname !== next.pathname || last.search !== next.search) last = next;
    return last;
  };
};

const listenTo = (events: string[]) => (listener: () => void) => {
  for (const event of events) window.addEventListener(event, listener);
  return () => {
    for (const event of events) window.removeEventListener(event, listener);
  };
};

/** Tells every browser-history router on the page (the flow included) that the URL moved. */
export const announceUrlChange = () => window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));

/**
 * Adds a history entry, marked when a form opened it, and with the entries before it that hold an invitation. The rest of
 * the state is kept, as in `navigate`.
 */
const pushEntry = (url: string, fromForm?: boolean) => {
  const passflowInvited = invitedEntriesBehind() || undefined;
  window.history.pushState({ ...window.history.state, passflowFromForm: fromForm, passflowInvited }, '', url);
};

const browserBackToForm = () => {
  if (!window.history.state?.passflowFromForm) return false;
  window.history.back();
  return true;
};

/** The fragment of a sign-in landing the provider has not read yet: it reads and strips it after the flow's first move. */
const landingFragment = () =>
  urlCarriesAccessToken() || urlCarriesTwoFactorToken() || urlCarriesEmailChallenge() ? window.location.hash : '';

export const createBrowserHistory = (): FlowHistory => ({
  read: cached(() => ({ pathname: window.location.pathname, search: window.location.search })),
  subscribe: listenTo(['popstate']),
  backToForm: browserBackToForm,
  navigate: ({ pathname, search, hash }, { replace, fromForm }) => {
    const url = `${pathname}${withQuestionMark(search)}${hash ?? (replace ? landingFragment() : '')}`;
    // The current state is kept so a host router's own bookkeeping (its history
    // index and key) stays readable after the move.
    if (replace) window.history.replaceState(window.history.state, '', url);
    else pushEntry(url, fromForm);
    announceUrlChange();
  },
});

/** The location in the fragment. Its leading slash may be missing. */
export const readHash = (): FlowLocation => {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const queryAt = raw.indexOf('?');
  const pathname = queryAt >= 0 ? raw.slice(0, queryAt) : raw;
  return { pathname: pathname.startsWith('/') ? pathname : `/${pathname}`, search: queryAt >= 0 ? raw.slice(queryAt) : '' };
};

export const createHashHistory = (): FlowHistory => ({
  read: cached(readHash),
  subscribe: listenTo(['popstate', 'hashchange']),
  backToForm: browserBackToForm,
  navigate: ({ pathname, search }, { replace, fromForm }) => {
    const url = `${window.location.pathname}${window.location.search}#${pathname}${withQuestionMark(search)}`;
    if (replace) window.history.replaceState(window.history.state, '', url);
    else pushEntry(url, fromForm);
    announceUrlChange();
  },
});

export const createMemoryHistory = (initial: FlowLocation = { pathname: '/', search: '' }): FlowHistory => {
  const entries: { location: FlowLocation; fromForm?: boolean }[] = [{ location: initial }];
  const listeners = new Set<() => void>();
  const last = () => entries[entries.length - 1] as (typeof entries)[number];
  const announce = () => {
    for (const listener of listeners) listener();
  };
  return {
    read: () => last().location,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    navigate: ({ pathname, search }, { replace, fromForm }) => {
      const location = { pathname, search: withQuestionMark(search) };
      if (replace) entries[entries.length - 1] = { ...last(), location };
      else entries.push({ location, fromForm });
      announce();
    },
    backToForm: () => {
      if (!last().fromForm) return false;
      entries.pop();
      announce();
      return true;
    },
  };
};
