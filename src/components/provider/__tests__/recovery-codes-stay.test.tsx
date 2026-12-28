import { Passflow, PassflowEvent } from '@passflow/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode, useEffect, useState, useSyncExternalStore } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { useAuth, usePassflow } from '@/hooks';
import { PassflowProvider } from '../passflow-provider';
import { passflowScreens } from '../screens';
import { appId, authTokens, installLandingEnvironment, jwt, type Network } from './support/federated-harness';

// In a cookie app the browser is signed in while the recovery codes of a first setup show. No render may take the user
// off them, also not after the five minutes in which core remembers the pending sign-in.

let network: Network;
let core: Passflow;
afterEach(() => {
  network.restore();
  told.length = 0;
});

const deliveries = [
  ['cookies', () => ({ token_delivery: 'cookie', cookies: ['access', 'refresh'], id_token: authTokens().id_token })],
  ['tokens', authTokens],
] as const;

/** What the app was told at each render: a guard in it would send a signed-out user back. */
const told: boolean[] = [];
const App = () => {
  const { isSignedIn } = useAuth();
  told.push(isSignedIn);
  return <p>{isSignedIn ? 'The app, signed in' : 'The app, signed out'}</p>;
};
/** A page of the app that is open to everybody. */
const useIsNotes = () =>
  useSyncExternalStore(
    (listener) => {
      window.addEventListener('popstate', listener);
      return () => window.removeEventListener('popstate', listener);
    },
    () => window.location.pathname === '/notes',
  );
/** An app that shows its own flow until somebody is signed in. */
const OwnFlow = () => (useAuth().isSignedIn || useIsNotes() ? <App /> : <PassflowFlow redirectUrl='/home' />);

/** The same, by core's event. */
const OwnFlowUntilSignIn = () => {
  const passflow = usePassflow();
  const [isOver, setIsOver] = useState(false);
  useEffect(() => {
    const subscriber = { onAuthChange: () => setIsOver(true) };
    passflow.subscribe(subscriber, [PassflowEvent.SignIn]);
    return () => passflow.unsubscribe(subscriber);
  }, [passflow]);
  return useIsNotes() || isOver ? <App /> : <PassflowFlow redirectUrl='/home' />;
};

const places = [
  ['the gate', { screens: passflowScreens, redirectUrl: '/home' }, <App key='app' />],
  ["an app's own PassflowFlow, by isSignedIn", { signInRequired: false }, <OwnFlow key='app' />],
  ["an app's own PassflowFlow, by the SignIn event", { signInRequired: false }, <OwnFlowUntilSignIn key='app' />],
] as const;

const codes = () => screen.queryByText('A1B2-C3D4');

describe.each(places)('the recovery codes in %s', (place, props, app) => {
  const showCodes = async (session: object, endedBefore = false) => {
    network = installLandingEnvironment({ pathname: '/signin', search: '' });
    window.history.pushState(
      null,
      '',
      `/two-factor-verify#tfa_token=${jwt({ type: 'tfa', aud: [appId], challenge_id: 'first-setup' })}`,
    );
    // The gate shows nothing of the app here, so the provider's instance is taken from its own calls.
    const asked = vi.spyOn(Passflow.prototype, 'isTwoFactorVerificationRequired');
    const { endpoints } = network;
    endpoints.set('/auth/2fa/enrollment', { data: { enrollment: 'direct' } });
    endpoints.set('/auth/2fa/setup/begin', { data: { secret: 'JBSWY3DPEHPK3PXP', qr_code: '', totp_digits: 6 } });
    endpoints.set('/auth/2fa/setup/confirm', {
      data: { enabled: true, recovery_codes: ['A1B2-C3D4'], login_completed: true, ...session },
    });
    endpoints.set('/auth/refresh', { data: session });
    render(
      <StrictMode>
        <PassflowProvider appId={appId} url='https://auth.example.com' {...props}>
          {app}
        </PassflowProvider>
      </StrictMode>,
    );
    await network.releaseSettings({
      ...network.settingsData,
      token_delivery: 'token_delivery' in session ? 'cookie' : 'json_body',
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Get Started' }));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '123456' } });
    core = asked.mock.contexts.at(-1) as Passflow;
    // What an earlier session of this page leaves behind.
    if (endedBefore)
      act(() => core['subscribeStore'].notify(PassflowEvent.SessionExpired, { reason: 'refresh_failed' } as never));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Enable' }));
    await waitFor(() => expect(codes()).toBeInTheDocument());
    // Core checks the session after `SignIn` and ends the call later than that: the flow is gone by then, as in a browser.
    core.session({ createSession: () => new Promise((resolve) => setTimeout(resolve, 30)) });
  };

  it.each(deliveries)('%s: stay for longer than five minutes, also as the session is refreshed', async (name, session) => {
    await showCodes(session());
    const later = Date.now() + 6 * 60_000;
    vi.spyOn(Date, 'now').mockImplementation(() => later);
    expect(core.isTwoFactorVerificationRequired()).toBe(false);
    const events: string[] = [];
    core.subscribe({ onAuthChange: (event) => void events.push(event) }, [PassflowEvent.Refresh, PassflowEvent.SignIn]);
    if (name === 'cookies') await act(async () => void (await core.refreshToken()));
    // Any move or render of the page asks again who is signed in.
    await act(async () => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(events).toEqual(name === 'cookies' ? [PassflowEvent.Refresh] : []);
    expect(codes()).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('The app, signed in')).toBeInTheDocument();
    // The flow may be gone by now: Continue still ends on `redirectUrl`.
    await waitFor(() => expect([window.location.pathname, ...network.forwards].join(' ')).toContain('/home'));
  });

  it.each([
    ['', false],
    [', after an earlier session of the page', true],
  ])('cookies: whoever leaves them with Back is signed in%s', async (_, endedBefore) => {
    await showCodes(deliveries[0][1](), endedBefore);
    await act(async () => {
      window.history.replaceState(null, '', '/signin');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByText('The app, signed in')).toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));
    expect(network.forwards).toEqual([]);
    expect(told).not.toContain(false);
    expect(window.location.pathname).toBe(place === 'the gate' ? '/home' : '/signin');
  });

  // With tokens the gate asks for the sign-in at every address.
  it.each(place === 'the gate' ? [deliveries[0]] : deliveries)(
    '%s: whoever leaves them by a link stays on its page',
    async (name, session) => {
      await showCodes(session());
      await act(async () => {
        window.history.pushState(null, '', '/notes');
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      expect(await screen.findByText(name === 'cookies' ? 'The app, signed in' : 'The app, signed out')).toBeInTheDocument();
      await act(() => new Promise((resolve) => setTimeout(resolve, 80)));
      expect(window.location.pathname).toBe('/notes');
      expect(network.forwards).toEqual([]);
    },
  );

  it('tokens: whoever leaves them with Back signs in again', async () => {
    await showCodes(authTokens());
    await act(async () => {
      window.history.replaceState(null, '', '/signin');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByRole('button', { name: 'Sign In' })).toBeInTheDocument();
    expect(core.isAuthenticated()).toBe(false);
  });
});
