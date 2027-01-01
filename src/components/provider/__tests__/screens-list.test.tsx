import { Passflow } from '@passflow/core';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, type ReactNode, StrictMode, useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginButton } from '@/components/login-button';
import { useAuth } from '@/hooks/use-auth';
import { PassflowProvider } from '../passflow-provider';
import { type PassflowScreenProps, passflowScreens } from '../screens';
import {
  appId,
  authTokens,
  installLandingEnvironment,
  jwt,
  type Network,
  writeOidcSlot,
  writeSlot,
} from './support/federated-harness';

// Who answers the address of a flow: a screen of the list, the hosted page, or the app.

const askedPage = 'passflow_return_to';
const hosted = 'https://auth.example.com/web';
const { signIn, signUp, forgotPassword, invitation } = passflowScreens;
const address = () => location.pathname + location.search + location.hash;
let network: Network;
let start: { mock: { calls: unknown[][] } };

const theApp = <p>The app</p>;
const open = (path: string, props: Partial<ComponentProps<typeof PassflowProvider>> = {}, children: ReactNode = theApp) => {
  const { pathname, search } = new URL(path, 'http://localhost');
  network = installLandingEnvironment({ pathname, search });
  return () =>
    render(
      <StrictMode>
        <PassflowProvider appId={appId} url='https://auth.example.com' {...props}>
          {children}
        </PassflowProvider>
      </StrictMode>,
    );
};
const show = async (path: string, props?: Partial<ComponentProps<typeof PassflowProvider>>, children?: ReactNode) => {
  open(path, props, children)();
  await network.releaseSettings();
};
const storeSession = () => {
  const earlier = new Passflow({ url: 'https://auth.example.com', appId, parseQueryParams: false });
  earlier.setTokens(authTokens() as never);
  earlier.dispose();
};
const moveTo = (path: string) =>
  act(async () => {
    history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
const form = () => screen.findByRole('button', { name: 'Sign In' });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  start = vi.spyOn(Passflow.prototype, 'authRedirect').mockReturnValue(new Promise(() => undefined));
});
afterEach(() => network.restore());

describe('with no list', () => {
  it('a signed-out user goes to the hosted sign-in', async () => {
    await show('/notes');
    expect(await screen.findByTestId('hosted-sign-in-starting')).toBeInTheDocument();
    expect(start.mock.calls).toEqual([[{ redirectUrl: `${location.origin}/` }]]);
    expect(sessionStorage.getItem(askedPage)).toBe('/notes');
  });

  it.each(['/', '/signin', '/invitation?invite_token=t', '/two-factor-verify'])(
    'and no sign-in required, %s belongs to the app',
    async (path) => {
      await show(path, { signInRequired: false });
      expect(screen.getByText('The app')).toBeInTheDocument();
      expect(address()).toBe(path);
      expect(start.mock.calls).toEqual([]);
      expect(network.forwards).toEqual([]);
    },
  );
});

describe('with one screen listed', () => {
  it('that flow is in the app and the others are hosted', async () => {
    await show('/notes', { screens: { signIn } });
    await form();
    expect(address()).toBe('/signin');
    expect(start.mock.calls).toEqual([]);

    await userEvent.click(screen.getByRole('link', { name: 'Sign Up' }));
    expect(await screen.findByTestId('hosted-sign-in-starting')).toBeInTheDocument();
    expect(start.mock.calls).toEqual([[{ redirectUrl: `${location.origin}/`, prompt: 'create' }]]);
    expect(sessionStorage.getItem(askedPage)).toBe('/notes');
  });

  it('and no sign-in required, only its addresses are not the app', async () => {
    await show('/notes', { screens: { signIn }, signInRequired: false });
    expect(screen.getByText('The app')).toBeInTheDocument();
    await moveTo('/signin');
    await form();
    expect(screen.queryByText('The app')).toBeNull();
    await moveTo('/two-factor-setup-magic-link');
    expect(screen.getByText('The app')).toBeInTheDocument();
  });

  it('and no sign-in required, a signed-in user on the form gets the app', async () => {
    const mount = open('/signin', { screens: { signIn }, signInRequired: false });
    storeSession();
    mount();
    await network.releaseSettings();
    await screen.findByText('The app');
    expect(address()).toBe('/');
  });
});

it('a screen of the app gets the addresses, and null for a flow that is disabled', async () => {
  const seen: PassflowScreenProps[] = [];
  const Own = (props: PassflowScreenProps) => {
    seen.push(props);
    return <p>My sign-in</p>;
  };
  const screens = { signIn: { component: Own, route: '/enter' }, signUp: 'disabled' } as const;
  await show('/notes', { screens, pathPrefix: '/auth' });
  await screen.findByText('My sign-in');
  expect(address()).toBe('/enter');
  expect(seen.at(-1)).toEqual({
    redirectUrl: `${location.origin}/`,
    relyingPartyId: 'localhost',
    signInPath: '/enter',
    signUpPath: null,
    forgotPasswordPath: '/auth/forgot-password',
    forgotPasswordSuccessPath: '/auth/forgot-password/success',
    accountRecoveryPath: '/auth/recovery',
    verifyOTPPath: '/auth/verify-challenge-otp',
    verifyMagicLinkPath: '/auth/verify-challenge-magic-link',
    twoFactorVerifyPath: '/auth/two-factor-verify',
  });
});

it('a list written inline does not move the page again when the app renders', async () => {
  network = installLandingEnvironment({ pathname: '/notes', search: '' });
  const moves = vi.spyOn(history, 'replaceState');
  let renderApp: (count: number) => void = () => undefined;
  const Root = () => {
    const [, setCount] = useState(0);
    renderApp = setCount;
    return (
      <PassflowProvider appId={appId} url='https://auth.example.com' screens={{ signIn: { component: SignInText } }}>
        <p>The app</p>
      </PassflowProvider>
    );
  };
  const SignInText = () => <p>My sign-in</p>;
  render(<Root />);
  await network.releaseSettings();
  await screen.findByText('My sign-in');
  for (const count of [1, 2, 3]) await act(async () => renderApp(count));
  expect(moves).toHaveBeenCalledTimes(1);
  expect(address()).toBe('/signin');
});

describe('a link to a hosted flow is forwarded, with nothing but its token', () => {
  it.each([
    ['/password/reset?token=a%2Bb&redirect_url=https://evil.example', `${hosted}/password/reset?token=a%2Bb&appId=${appId}`],
    ['/invitation?utm=1&amp;invite_token=t&x=2', `${hosted}/invitation?invite_token=t&appId=${appId}`],
    ['/recovery?email=a@example.com', `${hosted}/recovery?appid=${appId}`],
    ['/signin?invite_token=t', `${hosted}/invitation?invite_token=t&appId=${appId}`],
    [
      '/forgot-password?email=a@example.com',
      `${hosted}/forgot-password?appid=${appId}&redirectto=${encodeURIComponent(`${location.origin}/app/`)}`,
    ],
  ])('%s', async (path, target) => {
    await show(path, { redirectUrl: '/app/' });
    await waitFor(() => expect(network.forwards).toEqual([target]));
    expect(start.mock.calls).toEqual([]);
  });

  it('also for a signed-in user', async () => {
    const mount = open('/invitation?invite_token=t', { screens: { signIn } });
    storeSession();
    mount();
    await network.releaseSettings();
    await waitFor(() => expect(network.forwards).toEqual([`${hosted}/invitation?invite_token=t&appId=${appId}`]));
  });
});

it('an invitation that opens in the app is accepted after a hosted sign-in', async () => {
  const token = jwt({ type: 'invite', tenant_name: 'My Workspace' });
  await show(`/invitation?invite_token=${token}`, { screens: { invitation } });
  await waitFor(() => expect(start.mock.calls).toHaveLength(1));
  expect(sessionStorage.getItem(askedPage)).toBe(`/invitation?invite_token=${token}`);
});

describe('back from the hosted sign-up', () => {
  const signInButton = () => screen.findByRole('button', { name: 'Sign in' });

  it('the button opens the sign-in of the app, and its link opens the sign-up again', async () => {
    const mount = open('/signup', { screens: { signIn, forgotPassword } });
    writeOidcSlot({ state: 'landing-state' });
    mount();
    await network.releaseSettings();
    await userEvent.click(await signInButton());
    await form();
    expect(address()).toBe('/signin');
    expect(start.mock.calls).toEqual([]);
    await userEvent.click(screen.getByRole('link', { name: 'Sign Up' }));
    await waitFor(() => expect(start.mock.calls).toHaveLength(1));
  });

  it('the button opens the hosted sign-in, not the sign-up, also on a page the browser restores', async () => {
    await show('/signup');
    await waitFor(() => expect(start.mock.calls).toEqual([[expect.objectContaining({ prompt: 'create' })]]));
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });
    await userEvent.click(await signInButton());
    expect(start.mock.calls.slice(1)).toEqual([[{ redirectUrl: `${location.origin}/` }]]);
  });
});

describe('an app with public pages', () => {
  /** A usual guard: it sends a signed-out user to the sign-in. */
  const Guarded = () => {
    const { isSignedIn } = useAuth();
    useEffect(() => {
      if (isSignedIn) return;
      history.pushState(null, '', '/signin');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, [isSignedIn]);
    return isSignedIn ? theApp : null;
  };
  const publicApp = { signInRequired: false };

  it('a guard does not lose the answer of a hosted sign-in', async () => {
    const mount = open('/?code=landing-code&state=landing-state', { ...publicApp, screens: {} }, <Guarded />);
    writeOidcSlot({ state: 'landing-state' });
    network.endpoints.set('/oidc/token', { data: authTokens() });
    mount();
    await network.releaseSettings();
    expect(await screen.findByText('The app')).toBeInTheDocument();
    expect(address()).toBe('/');
    expect(start.mock.calls).toEqual([]);
  });

  it('a guard does not lose the answer of a social sign-in', async () => {
    const mount = open('/?code=landing-code&user_state=state', { ...publicApp, screens: { signIn } }, <Guarded />);
    writeSlot();
    mount();
    await network.releaseSettings();
    await network.releaseExchange();
    expect(await screen.findByText('The app')).toBeInTheDocument();
    expect(address()).toBe('/');
  });

  it('a guard does not start the hosted sign-in again on the page a refused one came back to', async () => {
    await show('/?error=access_denied', { ...publicApp, screens: {} }, <Guarded />);
    expect(await screen.findByRole('button', { name: 'Sign in again' })).toBeEnabled();
    expect(address()).toBe('/signin');
    expect(start.mock.calls).toEqual([]);
  });

  it('the button after a failed return keeps the page asked for before it', async () => {
    const mount = open('/?code=landing-code&state=landing-state', { ...publicApp, screens: { signIn } });
    writeOidcSlot({ state: 'landing-state' });
    sessionStorage.setItem(askedPage, '/private');
    network.endpoints.set('/oidc/token', { data: { error: 'invalid_grant' }, status: 400 });
    // jsdom has no Navigation API.
    const navigation = new EventTarget();
    vi.stubGlobal('navigation', navigation);
    const replaceState = history.replaceState.bind(history);
    vi.spyOn(history, 'replaceState').mockImplementation((...args) => {
      const from = { url: location.href };
      replaceState(...args);
      navigation.dispatchEvent(Object.assign(new Event('currententrychange'), { navigationType: 'replace', from }));
    });
    mount();
    await network.releaseSettings();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));
    await form();
    expect(sessionStorage.getItem(askedPage)).toBe('/private');
    vi.unstubAllGlobals();
  });

  it('a refused social sign-in says why once the sign-in button opens the form', async () => {
    await show('/?error=access_denied&message=No', { ...publicApp, screens: { signIn } }, <LoginButton />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/couldn't continue this authentication request/)).toBeInTheDocument();
    expect(address()).toBe('/signin?error=access_denied&message=No');
    expect(sessionStorage.getItem(askedPage)).toBeNull();
  });

  it('a page left without a sign-in is not opened by a later one', async () => {
    await show('/notes', { ...publicApp, screens: { signIn } }, <LoginButton />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    await form();
    expect(sessionStorage.getItem(askedPage)).toBe('/notes');
    await moveTo('/');
    expect(sessionStorage.getItem(askedPage)).toBeNull();
  });

  it('the sign-in button starts the hosted sign-in with the return address of the provider', async () => {
    await show('/app/notes', { ...publicApp, screens: { invitation }, redirectUrl: '/app/' }, <LoginButton />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(start.mock.calls).toEqual([[{ redirectUrl: `${location.origin}/app/` }]]);
    expect(sessionStorage.getItem(askedPage)).toBe('/app/notes');
  });
});

it('after a refused hosted return, the button opens the sign-in of the app', async () => {
  const mount = open('/?error=invalid_request&state=landing-state', { screens: { signIn, signUp } });
  writeOidcSlot({ state: 'landing-state' });
  sessionStorage.setItem(askedPage, '/notes');
  mount();
  await network.releaseSettings();
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));
  await form();
  expect(address()).toBe('/signin');
  expect(sessionStorage.getItem(askedPage)).toBe('/notes');
  expect(start.mock.calls).toEqual([]);
});
