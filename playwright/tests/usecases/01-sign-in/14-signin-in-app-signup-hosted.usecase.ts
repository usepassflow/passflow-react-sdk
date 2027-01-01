import { expect } from '../../../fixture';
import { hostedSession, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { mount } from '../../hosted-page.helpers';
import { fillCredentials } from '../../passwordless-approval.helpers';
import { expectWithRequest, mockSignInRequests, requestQuery, serveHostedLogin } from '../../server-screens.helpers';
import { expectAppAt, signInForm, useGateApp } from '../../sign-in-gate.helpers';

let server: Awaited<ReturnType<typeof mockSignInRequests>>;
let hostedPages: URL[] = [];

usecase({
  id: 'signin-in-app-signup-hosted',
  title: 'Sign-in in the app, sign-up on the hosted login',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The server has every flow in the app but the sign-up, which has no path and so is on the hosted page. A signed-out user gets the sign-in in the app, chooses Sign Up, creates the account on the hosted page and comes back signed in.',
  summary: 'The app shows its own sign-in form, and Sign Up takes the user to the hosted login to create the account.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/password#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
      pkce_enabled: true,
      public_client: true,
      redirect_urls: ['<app>/'],
      screens: {
        hosted_login: true,
        base_url: '<app>',
        sign_in: '/signin',
        forgot_password: '/forgot-password',
        reset_password: '/password/reset',
        invitation: '/invitation',
      },
    },
    props: { PassflowProvider: { signInRequired: true } },
    url: '<app>/notes',
  },
  mocksFrom: ['server-screens.spec.ts', 'server-screens.helpers.ts', 'hosted-page.helpers.ts', 'sign-in-gate.helpers.ts'],
  mocks: async (page, config) => {
    await hostedSession(page, config.app);
    await useGateApp(page, { screens: null });
    hostedPages = await serveHostedLogin(page);
    server = await mockSignInRequests(page);
    await serveApp(page, config.app, { public_client: true });
  },
  steps: [
    {
      title: 'Open a page of the app signed out',
      run: async (page) => {
        await page.goto('/notes');
        await expect(signInForm(page)).toBeVisible();
        await expectWithRequest(page, '/signin');
      },
    },
    {
      title: 'Choose Sign Up',
      run: async (page) => {
        await page.getByRole('link', { name: 'Sign Up' }).click();
        await expectWithRequest(page, `${mount}/signup`);
        await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
        expect(hostedPages.map((url) => url.pathname)).toEqual(['/web/signup']);
      },
    },
    {
      title: 'Create the account and come back signed in',
      run: async (page) => {
        await fillCredentials(page);
        await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
        await expectAppAt(page, '/notes');
        const { parent_challenge_id } = requestQuery();
        const user = expect.objectContaining({ email: 'mailbox@example.com' });
        expect(server.signIns).toEqual([expect.objectContaining({ user, parent_challenge_id })]);
        expect(server.starts).toHaveLength(1);
      },
    },
  ],
});
