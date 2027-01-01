import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, password, tokens } from '../../email-verification.helpers';

const answer = tokens();
let registrations: unknown[] = [];

usecase({
  id: 'signup-password',
  title: 'Sign up with an email and a password',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'A new user types an email and a password on the embedded sign-up form. The form lists the password rules. The account is created and the user is signed in.',
  summary: 'A new user types an email and a password that meets the listed rules, and the account is created.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/sign-up#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['signup.spec.ts', 'password-policy.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    registrations = await answerPosts(page, '/auth/register', answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-up form',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
        await expect(page.getByText('At least 8 characters', { exact: true })).toBeVisible();
      },
    },
    {
      title: 'Type the email and password',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Sign up',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
        await expectSignedIn(page, answer);
        expect(registrations).toEqual([
          expect.objectContaining({ user: expect.objectContaining({ email: 'mailbox@example.com', password }) }),
        ]);
      },
    },
  ],
});
