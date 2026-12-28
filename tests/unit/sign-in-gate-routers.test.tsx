import { PassflowProvider, passflowScreens } from '@passflow/react';
import { createRootRoute, createRoute, createRouter, Link, Outlet, RouterProvider } from '@tanstack/react-router';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FC } from 'react';
import {
  BrowserRouter,
  createBrowserRouter,
  Link as RrLink,
  Route as RrRoute,
  RouterProvider as RrRouterProvider,
  Routes as RrRoutes,
  useLoaderData,
} from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Link as WouterLink, Route as WouterRoute, Switch as WouterSwitch } from 'wouter';
import { credentials, json, page } from './support/cookie-page';
import { providerConfig } from './support/passflow-fixtures';

// An app with its own router inside a provider that asks for the sign-in: the asked page opens in that router, and Back
// and Forward still work in it. A router made outside React has read the first address, and run its loaders, before.

const loadNotes = vi.fn(async () => (localStorage.getItem('access') ? 'notes loaded' : 'refused'));
const Notes: FC<{ text?: string }> = ({ text = 'notes loaded' }) => <p>{text}</p>;

const ReactRouterApp: FC = () => (
  <BrowserRouter>
    <RrRoutes>
      <RrRoute
        path='/'
        element={
          <>
            <RrLink to='/notes'>To notes</RrLink>
            <RrLink to='/signin'>To sign-in</RrLink>
          </>
        }
      />
      <RrRoute path='/notes' element={<Notes />} />
    </RrRoutes>
  </BrowserRouter>
);
const LoadedNotes: FC = () => <Notes text={useLoaderData()} />;

const WouterApp: FC = () => (
  <WouterSwitch>
    <WouterRoute path='/'>
      <WouterLink href='/notes'>To notes</WouterLink>
      <WouterLink href='/signin'>To sign-in</WouterLink>
    </WouterRoute>
    <WouterRoute path='/notes'>
      <Notes />
    </WouterRoute>
  </WouterSwitch>
);

const makeTanStackApp = (): FC => {
  const root = createRootRoute({ component: Outlet });
  const home = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => (
      <>
        <Link to='/notes'>To notes</Link>
        <Link to='/signin'>To sign-in</Link>
      </>
    ),
  });
  const notes = createRoute({
    getParentRoute: () => root,
    path: '/notes',
    loader: loadNotes,
    component: () => <Notes text={notes.useLoaderData()} />,
  });
  const router = createRouter({ routeTree: root.addChildren([home, notes]) });
  return () => <RouterProvider router={router as never} />;
};
const makeDataRouterApp = (): FC => {
  const router = createBrowserRouter([
    {
      path: '/',
      element: (
        <>
          <RrLink to='/notes'>To notes</RrLink>
          <RrLink to='/signin'>To sign-in</RrLink>
        </>
      ),
    },
    { path: '/notes', loader: loadNotes, element: <LoadedNotes /> },
  ]);
  return () => <RrRouterProvider router={router} />;
};

/** The Navigation API, which this test browser has not: it tells of every move of the address. */
const announceMoves = () => {
  const navigation = new EventTarget();
  vi.stubGlobal('navigation', navigation);
  for (const method of ['pushState', 'replaceState'] as const) {
    const move = history[method].bind(history);
    vi.spyOn(history, method).mockImplementation((...given) => {
      move(...given);
      navigation.dispatchEvent(new Event('currententrychange'));
    });
  }
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const signIn = async () => {
  await userEvent.type(await screen.findByLabelText('Email'), credentials.email);
  await userEvent.type(screen.getByLabelText('Password'), credentials.password);
  await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
};

describe.each([
  { name: 'React Router', make: () => ReactRouterApp, hasLoader: false },
  { name: 'React Router with createBrowserRouter', make: makeDataRouterApp, hasLoader: true },
  { name: 'TanStack Router', make: makeTanStackApp, hasLoader: true },
  { name: 'Wouter', make: () => WouterApp, hasLoader: false },
])('$name', ({ make, hasLoader }) => {
  const open = async (path: string, signInRequired = true) => {
    loadNotes.mockClear();
    const server = page({ path, recordLocation: false, settings: { token_delivery: 'json_body' } });
    server.routes.set('/auth/login', { data: json() });
    const App = make();
    render(
      <PassflowProvider {...providerConfig} signInRequired={signInRequired} screens={passflowScreens}>
        <App />
      </PassflowProvider>,
    );
    if (signInRequired) await screen.findByRole('button', { name: 'Sign In' });
  };

  it('opens the asked page after the sign-in', async () => {
    await open('/notes');
    expect(location.pathname).toBe('/signin');
    await signIn();
    expect(await screen.findByText('notes loaded')).toBeInTheDocument();
    expect(location.pathname).toBe('/notes');
    if (hasLoader) await waitFor(() => expect(loadNotes.mock.results.length).toBeGreaterThan(0));
  });

  it('its link on a public page opens the sign-in, and Back returns to the page', async () => {
    announceMoves();
    await open('/', false);
    await userEvent.click(await screen.findByRole('link', { name: 'To sign-in' }));
    expect(await screen.findByRole('button', { name: 'Sign In' })).toBeInTheDocument();
    expect(location.pathname).toBe('/signin');
    await act(async () => history.back());
    await userEvent.click(await screen.findByRole('link', { name: 'To sign-in' }));
    await signIn();
    expect(await screen.findByRole('link', { name: 'To notes' })).toBeInTheDocument();
    expect(location.pathname).toBe('/');
  });

  it('moves in the app and goes back', async () => {
    await open('/');
    await signIn();
    await userEvent.click(await screen.findByRole('link', { name: 'To notes' }));
    await screen.findByText('notes loaded');
    await act(async () => history.back());
    expect(await screen.findByRole('link', { name: 'To notes' })).toBeInTheDocument();
    expect(location.pathname).toBe('/');
  });
});
