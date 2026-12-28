import { expect } from '../../../fixture';
import { serveApp, standInPage } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { jwt, tokens } from '../../email-verification.helpers';
import { api, expectAppAt, gateAppId, signInForm, useGateApp } from '../../sign-in-gate.helpers';

let starts: URL[] = [];

usecase({
  id: 'signin-in-app-signup-hosted',
  title: 'Sign up on the hosted page of an app with its own sign-in',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The app shows every flow but the sign-up, which is on the hosted page. A signed-out user gets the sign-in in the app, chooses Sign Up, creates the account on the hosted page and comes back signed in.',
  docs: 'https://docs.usepassflow.com/guides/authentication/password#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
      pkce_enabled: true,
      public_client: true,
      redirect_urls: ['<app>/'],
    },
    props: { PassflowProvider: { signInRequired: true, screens: { '...': '<passflowScreens>', signUp: 'redirect' } } },
    url: '<app>/notes',
  },
  mocksFrom: ['sign-in-gate-hosted.spec.ts', 'sign-in-gate.helpers.ts'],
  mocks: async (page, config) => {
    starts = [];
    await useGateApp(page, {
      screens: { signIn: 'ours', signUp: 'redirect', forgotPassword: 'ours', resetPassword: 'ours', invitation: 'ours' },
    });
    await page.route(`${api}/oidc/authorize**`, (route) => {
      starts.push(new URL(route.request().url()));
      return route.fulfill({ contentType: 'text/html', body: standInPage('<h1>Hosted sign-up (simulated)</h1>') });
    });
    await page.route(`${api}/oidc/token`, (route) =>
      route.fulfill({
        json: {
          ...tokens(),
          id_token: jwt({
            type: 'id_token',
            aud: [gateAppId],
            email: 'mailbox@example.com',
            nonce: starts.at(-1)?.searchParams.get('nonce'),
          }),
        },
      }),
    );
    await serveApp(page, config.app, { public_client: true });
  },
  steps: [
    {
      title: 'Open a page of the app signed out',
      run: async (page) => {
        await page.goto('/notes');
        await expect(signInForm(page)).toBeVisible();
        await expect(page).toHaveURL((url) => url.pathname === '/signin');
      },
    },
    {
      title: 'Choose Sign Up',
      run: async (page) => {
        await page.getByRole('link', { name: 'Sign Up' }).click();
        await expect(page.getByRole('heading', { name: 'Hosted sign-up (simulated)' })).toBeVisible();
        expect(starts.map((start) => start.searchParams.get('prompt'))).toEqual(['create']);
      },
    },
    {
      title: 'Come back signed in',
      run: async (page) => {
        await page.goto(`/?code=hosted-code&state=${starts[0]?.searchParams.get('state')}`);
        await expectAppAt(page, '/notes');
      },
    },
  ],
});
