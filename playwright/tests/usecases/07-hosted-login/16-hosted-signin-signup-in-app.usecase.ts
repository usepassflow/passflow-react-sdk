import { expect } from '../../../fixture';
import { HOSTED_SESSION_PROPS, HOSTED_SESSION_SERVER, hostedSession, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectForm, mount } from '../../hosted-page.helpers';
import { fillCredentials } from '../../passwordless-approval.helpers';
import { expectWithRequest, mockSignInRequests, requestQuery, serveHostedLogin } from '../../server-screens.helpers';
import { api, expectAppAt, useGateApp } from '../../sign-in-gate.helpers';

let server: Awaited<ReturnType<typeof mockSignInRequests>>;

usecase({
  id: 'hosted-signin-signup-in-app',
  title: 'Sign in on the hosted login, sign up in the app',
  surface: 'hosted',
  family: 'hosted',
  description:
    "The app shows only the sign-up itself. A signed-out user opens a page of the app and gets the hosted sign-in. Sign Up there opens the app's own form for the same sign-in. After the new account the app shows the page the user asked for.",
  summary: "Sign Up on the hosted login opens the app's own form, and the new user lands on the page they asked for.",
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
      pkce_enabled: true,
      public_client: true,
      redirect_urls: ['<app>/'],
      screens: { hosted_login: true, base_url: '<app>', sign_up: '/signup' },
    },
    props: HOSTED_SESSION_PROPS,
    url: '<app>/notes',
    account: HOSTED_SESSION_SERVER,
  },
  mocksFrom: ['server-screens.spec.ts', 'server-screens.helpers.ts', 'hosted-page.helpers.ts', 'sign-in-gate.helpers.ts'],
  mocks: async (page, config) => {
    await hostedSession(page, config.app);
    await useGateApp(page, { screens: null });
    await serveHostedLogin(page);
    server = await mockSignInRequests(page, { signIn: `${api}/web/signin` });
    await serveApp(page, config.app, { public_client: true });
  },
  steps: [
    {
      title: 'Open a page of the app signed out',
      run: async (page) => {
        await page.goto('/notes');
        await expectForm(page);
        await expectWithRequest(page, `${mount}/signin`);
      },
    },
    {
      title: 'Choose Sign Up',
      run: async (page) => {
        await page.getByRole('link', { name: 'Sign Up' }).click();
        await expectWithRequest(page, '/signup');
        await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Create the account and get the page',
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
