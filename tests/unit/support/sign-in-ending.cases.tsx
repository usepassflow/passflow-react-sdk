import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FC } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redirect, Route, Switch } from 'wouter';
import {
  appId,
  authTokens,
  deferred,
  factorAnswer,
  installLandingEnvironment,
  type Network,
} from '@/components/provider/__tests__/support/federated-harness';
import { PassflowFlow, PassflowProvider, useAuth } from '@/index';

// The end of a sign-in moves the address in the task that signed the user in. The page there must render signed in: what
// it shows to a signed-out user would move the address on to the sign-in.

let network: Network;
/** The event being handled. React 18 renders at once what a click or a move of the address changes, and the rest a task later. */
let handled: Event | undefined;
const ownEvent = Object.getOwnPropertyDescriptor(window, 'event');
beforeEach(() => {
  // Under Vitest `window.event` stays the last one for good, so everything would render at once.
  handled = undefined;
  Object.defineProperty(window, 'event', { configurable: true, get: () => handled });
  const { dispatchEvent } = window;
  vi.spyOn(window, 'dispatchEvent').mockImplementation((event) => {
    handled = event;
    try {
      return dispatchEvent.call(window, event);
    } finally {
      handled = undefined;
    }
  });
});
afterEach(() => {
  network.restore();
  if (ownEvent) Object.defineProperty(window, 'event', ownEvent);
});

const target = () => `${location.origin}/in-app`;

/** An app page that shows the flow in place while signed out. */
const InPlace: FC = () => (useAuth().isSignedIn ? <p>The app</p> : <PassflowFlow redirectUrl={target()} />);

/** An app with a sign-in route of its own and a guard on its page. */
const Guarded: FC = () => {
  const { isSignedIn } = useAuth();
  return (
    <Switch>
      <Route path='/in-app'>{isSignedIn ? <p>The app</p> : <Redirect to='/auth/signin' replace />}</Route>
      <Route>
        <PassflowFlow pathPrefix='/auth' redirectUrl={target()} />
      </Route>
    </Switch>
  );
};

const signIn = async (App: FC, answer: unknown) => {
  network = installLandingEnvironment({ pathname: '/in-app', search: '' });
  const login = deferred<{ data: unknown }>();
  network.endpoints.set('/auth/login', login.promise);
  network.endpoints.set('/auth/2fa/enrollment', { data: { enrollment: 'verify', totp_digits: 6 } });
  network.endpoints.set('/v2/auth/2fa/challenge', {
    data: {
      challenge_id: 'federated-factor',
      method: 'totp',
      suggested_method: 'totp',
      totp_digits: 6,
      alternative_methods: [],
      expires_at: new Date(Date.now() + 300_000).toISOString(),
    },
  });
  for (const path of ['/auth/2fa/verify', '/v2/auth/2fa/verify']) network.endpoints.set(path, { data: authTokens() });
  render(
    <PassflowProvider url='https://auth.example.com' appId={appId} signInRequired={false}>
      <App />
    </PassflowProvider>,
  );
  await network.releaseSettings();
  await userEvent.type(await screen.findByLabelText('Email'), 'mailbox@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Password1!');
  await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  // Not in `act`, which would render every change at once.
  login.resolve({ data: answer });
};

const expectApp = async () => {
  await screen.findByText('The app');
  await act(async () => {});
  expect(location.pathname).toBe('/in-app');
  expect(network.forwards).toEqual([]);
};

export function signInEndingCases(engine: string) {
  describe(`a sign-in on an app page, React ${engine}`, () => {
    const pages = [
      ['with the flow in place', InPlace],
      ['behind a guard of the app', Guarded],
    ] as const;

    it.each(pages)('a password ends on the page %s', async (_, App) => {
      await signIn(App, authTokens());
      await expectApp();
    });

    it.each(pages)('a second factor ends on the page %s', async (_, App) => {
      await signIn(App, factorAnswer());
      fireEvent.change(await screen.findByLabelText('Verification code'), { target: { value: '123456' } });
      await expectApp();
    });
  });
}
