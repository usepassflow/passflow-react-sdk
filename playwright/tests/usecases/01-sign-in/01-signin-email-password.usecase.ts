import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, password, tokens } from '../../email-verification.helpers';

const answer = tokens();
let logins: unknown[] = [];

usecase({
  id: 'signin-email-password',
  title: 'Sign in with an email and a password',
  surface: 'sdk',
  family: 'sign-in',
  description: 'The user types an email and a password on the embedded sign-in form and is signed in.',
  summary: 'The user types an email and a password on the sign-in form and is signed in.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/password#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      force_passwordless_login: false,
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['signin.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    logins = await answerPosts(page, '/auth/login', answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Type the email and password',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Sign in',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expectSignedIn(page, answer);
        expect(logins).toEqual([expect.objectContaining({ email: 'mailbox@example.com', password })]);
      },
    },
  ],
});
