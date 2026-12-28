import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { ForgotPassword, SignIn, SignUp } from '@/components/form';
import { PassflowProvider } from '../passflow-provider';
import { passflowScreens } from '../screens';
import { appId, authTokens, type HttpReply, installLandingEnvironment, type Network } from './support/federated-harness';

// The server takes only full addresses, so a path in `redirectUrl` leaves as one with every start that carries it.

let network: Network;
afterEach(() => network.restore());

const refused: HttpReply = {
  status: 400,
  data: { error: { id: 'error.invalid_request', status: 400, message: 'No.', location: '', time: '' } },
};
const started: HttpReply = { data: { challenge_id: 'started', expires_at: '2099-11-04T17:12:00Z' } };
const email = (challenge: string) => ({
  type: 'internal',
  strategy: { identity: 'email', challenge, transport: challenge === 'password' ? 'none' : 'email' },
});
const passkey = { type: 'passkey', strategy: {} };
const google = { type: 'fim', strategy: { fim_type: 'google' } };

const forms = { '/signin': SignIn, '/signup': SignUp, '/forgot-password': ForgotPassword };
/** The single forms, each on a route of the app. */
const SingleForm = ({ redirectUrl }: { redirectUrl: string }) => {
  const [Form] = useState(() => forms[window.location.pathname as keyof typeof forms]);
  return <Form redirectUrl={redirectUrl} />;
};

const places = [
  [
    'a single form',
    (redirectUrl: string) => (
      <PassflowProvider appId={appId} url='https://auth.example.com' signInRequired={false} federatedSignInMode='redirect'>
        <SingleForm redirectUrl={redirectUrl} />
      </PassflowProvider>
    ),
  ],
  [
    'PassflowFlow',
    (redirectUrl: string) => (
      <PassflowProvider appId={appId} url='https://auth.example.com' signInRequired={false} federatedSignInMode='redirect'>
        <PassflowFlow redirectUrl={redirectUrl} />
      </PassflowProvider>
    ),
  ],
  [
    'the provider',
    (redirectUrl: string) => (
      <PassflowProvider
        appId={appId}
        url='https://auth.example.com'
        screens={passflowScreens}
        redirectUrl={redirectUrl}
        federatedSignInMode='redirect'
      >
        <p>The app</p>
      </PassflowProvider>
    ),
  ],
] as const;

type Start = { page: string; methods: object[]; button: string | RegExp; path: string; again?: string | RegExp };
const passwordless = '/auth/passwordless/start';
const starts: Record<string, Start> = {
  'an emailed code': { page: '/signin', methods: [email('otp')], button: 'Sign In with email code', path: passwordless },
  'an emailed link, and one more': {
    page: '/signin',
    methods: [email('magic_link')],
    button: 'Sign In with email link',
    path: passwordless,
    again: /^Resend/,
  },
  'a sign-up by code': { page: '/signup', methods: [email('otp')], button: 'Sign Up with email code', path: passwordless },
  'a sign-up with a passkey': {
    page: '/signup',
    methods: [email('password'), passkey],
    button: /Passkey/,
    path: '/auth/passkey/register/start',
  },
  'a password reset': {
    page: '/forgot-password',
    methods: [email('password')],
    button: 'Send reset instructions',
    path: '/auth/password/reset',
  },
};

describe.each(places)('the redirectUrl of %s', (place, app) => {
  const open = async (page: string, methods: object[], redirectUrl: string) => {
    network = installLandingEnvironment({ pathname: page, search: '' });
    vi.stubGlobal('PublicKeyCredential', class {});
    render(app(redirectUrl));
    await network.releaseSettings({ ...network.settingsData, auth_strategies: methods });
  };
  describe.each(Object.entries(starts))('with %s', (_name, { page, methods, button, path, again }) => {
    it('leaves as the full address', async () => {
      await open(page, methods, '/home');
      network.endpoints.set(path, again ? started : refused);
      network.endpoints.set('/auth/passwordless/status', { data: { status: 'pending' } });
      const identity = await screen.findByRole('textbox', { name: /email/i });
      fireEvent.change(identity, { target: { value: 'reader@example.com' } });
      fireEvent.click(await screen.findByRole('button', { name: button }));
      const sent = () => network.requests.filter((request) => request.path === path).map(({ body }) => body.redirect_url);
      const address = `${window.location.origin}/home`;
      await waitFor(() => expect(sent()).toEqual([address]));
      // Only a flow shows the next screen by itself.
      if (!again || place === 'a single form') return;
      fireEvent.click(await screen.findByRole('button', { name: again }));
      await waitFor(() => expect(sent()).toEqual([address, address]));
    });
  });

  it('leaves as the full address with Google', async () => {
    await open('/signin', [email('password'), google], '/home');
    fireEvent.click(await screen.findByRole('button', { name: /google/i }));
    await waitFor(() => expect(network.forwards).toHaveLength(1));
    const start = new URL(network.forwards[0]!);
    expect(start.pathname).toBe('/auth/federated/start/google');
    expect(start.searchParams.get('redirect_url')).toBe(`${window.location.origin}/home`);
  });
});

// The server answers a typed code with the full address it was sent. For a path the user still stays in the app.
it.each(['browser', 'hash', 'memory'] as const)(
  'a typed code ends on the path with no page load, on the %s router',
  async (routerType) => {
    network = installLandingEnvironment({ pathname: '/signin', search: '' });
    network.endpoints.set(passwordless, started);
    network.endpoints.set('/auth/passwordless/complete', ({ body }) => {
      codes.push(body.otp);
      return { data: { ...authTokens(), redirect_url: `${window.location.origin}/home` } };
    });
    const codes: unknown[] = [];
    render(
      <PassflowProvider appId={appId} url='https://auth.example.com' signInRequired={false}>
        <PassflowFlow redirectUrl='/home' routerType={routerType} />
      </PassflowProvider>,
    );
    await network.releaseSettings({ ...network.settingsData, pkce_enabled: false, auth_strategies: [email('otp')] });
    fireEvent.change(await screen.findByRole('textbox', { name: /email/i }), { target: { value: 'reader@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In with email code' }));
    fireEvent.change(await screen.findByRole('textbox', { name: /code/i }), { target: { value: '613907' } });
    await waitFor(() => expect(codes).toEqual(['613907']));
    // What leaves the page comes after the answer, not with it.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(network.requests.some(({ path }) => path === '/auth/redirect/check')).toBe(false);
    expect(network.forwards).toEqual([]);
  },
);
