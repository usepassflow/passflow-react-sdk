import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { codeInput, codeStep, expectSignedIn, jwt, password, tokens } from '../../email-verification.helpers';

// The code screen names this address masked, as the shared code step does: a***@example.com.
const email = 'anna@example.com';
const answer = { ...tokens(), id_token: jwt({ type: 'id_token', email }) };
let registrations: unknown[] = [];
let validations: unknown[] = [];

usecase({
  id: 'signup-email-verification',
  title: 'Verify the email at sign-up',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'The app requires a verified email. After the sign-up form the server emails a six-digit code, and the account is created only when the user types it.',
  summary: 'After the sign-up form the user types the code Passflow emails, and only then is the account created.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/email-verification#what-the-user-sees',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
      registration_requires_verified_email: true,
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['email-verification.helpers.ts', 'email-verification.spec.ts'],
  mocks: async (page, config) => {
    registrations = await answerPosts(page, '/auth/register', codeStep());
    validations = await answerPosts(page, '/auth/validate', answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-up form',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
      },
    },
    {
      title: 'Type the email and password',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill(email);
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Sign up and get asked for the emailed code',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
        await expect(codeInput(page)).toBeVisible();
        expect(registrations).toEqual([expect.objectContaining({ user: expect.objectContaining({ email, password }) })]);
      },
    },
    {
      title: 'Type the code, signed in',
      run: async (page) => {
        await codeInput(page).fill('123456');
        await expectSignedIn(page, answer);
        expect(validations).toEqual([expect.objectContaining({ challenge_id: 'challenge-original', otp: '123456' })]);
      },
    },
  ],
});
