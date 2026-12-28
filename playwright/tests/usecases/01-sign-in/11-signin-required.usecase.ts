import { expect } from '../../../fixture';
import { answerPosts, serveApp, signInWithPassword } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { password, tokens } from '../../email-verification.helpers';
import { app, expectAppAt, loginButton, signInForm, useGateApp } from '../../sign-in-gate.helpers';

let logins: unknown[] = [];

usecase({
  id: 'signin-required',
  title: 'Open a page of an app that shows the sign-in itself',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'A signed-out user opens a page deep in the app. The provider shows the sign-in by itself, with no route or guard in the app, and then the page the user asked for. A sign-out shows the sign-in again.',
  docs: 'https://docs.usepassflow.com/guides/authentication/password#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      force_passwordless_login: false,
      pkce_enabled: true,
      redirect_urls: ['<app>/'],
    },
    props: { PassflowProvider: { signInRequired: true, screens: '<passflowScreens>' } },
    url: '<app>/notes?id=7#comments',
  },
  mocksFrom: ['sign-in-gate.spec.ts', 'sign-in-gate.helpers.ts'],
  mocks: async (page, config) => {
    await useGateApp(page);
    logins = await answerPosts(page, '/auth/login', tokens());
    await answerPosts(page, '/user/logout', { status: 'ok' });
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open a page of the app signed out',
      run: async (page) => {
        await page.goto('/notes?id=7#comments');
        await expect(signInForm(page)).toBeVisible();
        await expect(page).toHaveURL((url) => url.pathname === '/signin');
        await expect(app(page)).toHaveCount(0);
      },
    },
    {
      title: 'Sign in and get the page',
      run: async (page) => {
        await signInWithPassword(page);
        await expectAppAt(page, '/notes?id=7#comments');
        expect(logins).toEqual([expect.objectContaining({ email: 'mailbox@example.com', password })]);
      },
    },
    {
      title: 'Sign out',
      run: async (page) => {
        await loginButton(page).click();
        await expect(signInForm(page)).toBeVisible();
        await expect(app(page)).toHaveCount(0);
      },
    },
  ],
});
