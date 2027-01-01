import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { password } from '../../email-verification.helpers';
import { expectWithRequest, mockSignInRequests, requestQuery } from '../../server-screens.helpers';
import {
  app,
  appOrigin,
  expectAppAt,
  loginButton,
  signInForm,
  signInWithPassword,
  useGateApp,
} from '../../sign-in-gate.helpers';

let server: Awaited<ReturnType<typeof mockSignInRequests>>;

usecase({
  id: 'signin-required',
  title: 'A page that needs a sign-in, with the form in the app',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'A signed-out user opens a page deep in the app. The server has the sign-in in the app, so the provider asks the server first and then shows the form, with no route or guard in the app. After it comes the asked page. After a sign-out the form asks for the credentials again.',
  summary: 'A signed-out user opens a page deep in the app, signs in on the form the app shows, and lands on that page.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/password#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      force_passwordless_login: false,
      pkce_enabled: true,
      public_client: true,
      redirect_urls: ['<app>/'],
      screens: {
        hosted_login: true,
        base_url: '<app>',
        sign_in: '/signin',
        sign_up: '/signup',
        forgot_password: '/forgot-password',
        reset_password: '/password/reset',
        invitation: '/invitation',
      },
    },
    props: { PassflowProvider: { signInRequired: true } },
    url: '<app>/notes?id=7#comments',
  },
  mocksFrom: ['server-screens.spec.ts', 'server-screens.helpers.ts', 'sign-in-gate.helpers.ts'],
  mocks: async (page, config) => {
    await useGateApp(page, { screens: null });
    server = await mockSignInRequests(page);
    await answerPosts(page, '/user/logout', { status: 'ok' });
    await serveApp(page, config.app, { public_client: true });
  },
  steps: [
    {
      title: 'Open a page of the app signed out',
      run: async (page) => {
        await page.goto('/notes?id=7#comments');
        await expect(signInForm(page)).toBeVisible();
        await expectWithRequest(page, '/signin');
        await expect(app(page)).toHaveCount(0);
        expect(server.starts.map((start) => start.searchParams.get('redirect_uri'))).toEqual([`${appOrigin}/`]);
      },
    },
    {
      title: 'Sign in and get the page',
      run: async (page) => {
        await signInWithPassword(page);
        await expectAppAt(page, '/notes?id=7#comments');
        const { parent_challenge_id } = requestQuery();
        expect(server.signIns).toEqual([
          expect.objectContaining({ email: 'mailbox@example.com', password, parent_challenge_id }),
        ]);
      },
    },
    {
      title: 'Sign out',
      run: async (page) => {
        await loginButton(page).click();
        // The sign-out ends the server's session too, so the server comes back with a new request.
        await expectWithRequest(page, '/signin', {}, 2);
        await expect(signInForm(page)).toBeVisible();
        await expect(app(page)).toHaveCount(0);
        expect(server.signOuts).toHaveLength(1);
        expect(server.starts.map((start) => start.searchParams.get('max_age'))).toEqual([null, '0']);
      },
    },
  ],
});
