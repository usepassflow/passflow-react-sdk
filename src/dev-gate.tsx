// Dev only (not in the package): an app inside a provider that asks for the sign-in by itself, for the Playwright checks.
// It is at /gate, and its screens are at /signin and the other plain addresses. A test that wants it at every address sets
// `demoPath` to `/gate`, and `demoGate` to the provider props it needs. The app lists all of our screens, unless the
// test names its own list: for each flow `ours`, an address for our screen, `redirect` or `disabled`, or null for no list. Every page of the app is the SDK's signed-in
// screen with the LoginButton and a call its API can answer with a step-up challenge. An address
// that ends in /members is the page with a tenant's members. With `demoRouter` its pages are `/`, `/notes` and
// `/private` of that router, with its links; the last one sends a signed-out user to the sign-in. `gateApp` on window is for the tests.
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  Link as TanStackLink,
  Navigate as TanStackNavigate,
} from '@tanstack/react-router';
import type { ComponentProps, ReactNode } from 'react';
import { useEffect } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router';
import { TenantMembersPage } from '@/components/form';
import { LoginButton } from '@/components/login-button';
import { PassflowProvider } from '@/components/provider';
import { type PassflowScreens, passflowScreens } from '@/components/provider/screens';
import { Button } from '@/components/ui';
import { useAuth, usePassflow } from '@/hooks';
import { SignedInScreen } from './dev-signed-in';

type Flow = keyof PassflowScreens;
type DemoScreens = { [F in Flow]?: 'ours' | 'redirect' | 'disabled' | `/${string}` };

declare global {
  interface Window {
    demoGate?: Omit<Partial<ComponentProps<typeof PassflowProvider>>, 'screens'> & { screens?: DemoScreens | null };
    demoRouter?: 'react-router' | 'tanstack';
    gateApp?: {
      /** The address the app mounted on, one for each mount. */
      mounts: string[];
      /** What app code does that moves by itself after a sign-out. */
      signOutAndGoTo: (path: string) => Promise<void>;
      /** The two ways app code signs the user out. */
      signOut: { useAuth: () => Promise<unknown>; passflow: () => Promise<unknown> };
    };
  }
}

const mounts: string[] = [];

const GateAppPage = () => {
  const passflow = usePassflow();
  const { logout } = useAuth();
  useEffect(() => {
    mounts.push(window.location.pathname + window.location.search + window.location.hash);
  }, []);
  useEffect(() => {
    window.gateApp = {
      mounts,
      signOutAndGoTo: async (path) => {
        await passflow.logOut();
        window.history.pushState(null, '', path);
      },
      signOut: { useAuth: () => logout(), passflow: () => passflow.logOut() },
    };
  }, [passflow, logout]);
  return (
    <SignedInScreen>
      <LoginButton />
      <Button size='big' variant='secondary' type='button' onClick={() => void fetch('/api/protected').catch(() => undefined)}>
        Load protected
      </Button>
    </SignedInScreen>
  );
};

const Guarded = ({ page, to }: { page: ReactNode; to: ReactNode }) => (useAuth().isSignedIn ? page : to);

const ReactRouterApp = () => {
  const page = (
    <>
      <Link to='/notes'>Notes</Link> <Link to='/signin'>Sign-in page</Link> <Link to='/private?id=7#a'>Private</Link>
      <GateAppPage />
    </>
  );
  return (
    <BrowserRouter>
      <Routes>
        <Route path='/' element={page} />
        <Route path='/notes' element={page} />
        <Route path='/private' element={<Guarded page={page} to={<Navigate to='/signin' replace />} />} />
      </Routes>
    </BrowserRouter>
  );
};

const TanStackPage = () => (
  <>
    <TanStackLink to='/notes'>Notes</TanStackLink> <TanStackLink to='/signin'>Sign-in page</TanStackLink>{' '}
    <TanStackLink to='/private' search={{ id: 7 }} hash='a'>
      Private
    </TanStackLink>
    <GateAppPage />
  </>
);
const TanStackPrivate = () => <Guarded page={<TanStackPage />} to={<TanStackNavigate to='/signin' replace />} />;
const root = createRootRoute();
const makeTanStackRouter = () =>
  createRouter({
    routeTree: root.addChildren([
      ...(['/', '/notes'] as const).map((path) => createRoute({ getParentRoute: () => root, path, component: TanStackPage })),
      createRoute({ getParentRoute: () => root, path: '/private', component: TanStackPrivate }),
    ]),
  });
const tanStackRouter = window.demoRouter === 'tanstack' ? makeTanStackRouter() : undefined;

const DemoPages = () => {
  if (tanStackRouter) return <RouterProvider router={tanStackRouter} />;
  if (window.demoRouter === 'react-router') return <ReactRouterApp />;
  return window.location.pathname.endsWith('/members') ? <TenantMembersPage tenantId='tenant-1' /> : <GateAppPage />;
};

const screensOf = (demo: DemoScreens | null | undefined): PassflowScreens | undefined => {
  if (demo === undefined) return passflowScreens;
  if (demo === null) return undefined;
  return Object.fromEntries(
    (Object.entries(demo) as [Flow, string][]).map(([flow, value]) => {
      if (value === 'ours') return [flow, passflowScreens[flow]];
      return [flow, value.startsWith('/') ? { ...passflowScreens[flow], route: value } : value];
    }),
  );
};

export const GateApp = () => (
  <PassflowProvider
    url={process.env.PASSFLOW_URL ?? 'http://localhost:5432'}
    appId={process.env.PASSFLOW_APP_ID ?? 'test_app_id'}
    backend='/api'
    upgrade={{ interceptFetch: true }}
    {...window.demoGate}
    screens={screensOf(window.demoGate?.screens)}
  >
    <DemoPages />
  </PassflowProvider>
);
