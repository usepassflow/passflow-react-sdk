import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, password, tokens } from '../../email-verification.helpers';

const answer = tokens();
let logins: unknown[] = [];

usecase({
  id: 'signin-username-password',
  title: 'Sign in with a username',
  surface: 'sdk',
  family: 'sign-in',
  description: 'The user types a username, which needs no email or phone number, and a password, and is signed in.',
  summary: 'The user types a username and a password, with no email or phone number, and is signed in.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/username#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'username', challenge: 'password', transport: 'none' } }],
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
        await expect(page.getByLabel('Username', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Type the username and password',
      run: async (page) => {
        await page.getByLabel('Username', { exact: true }).fill('dana_lee');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Sign in',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expectSignedIn(page, answer);
        expect(logins).toEqual([expect.objectContaining({ username: 'dana_lee', password })]);
      },
    },
  ],
});
