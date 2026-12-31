import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, password, tokens } from '../../email-verification.helpers';

const answer = tokens();
let registrations: unknown[] = [];

usecase({
  id: 'signup-passwordless-registration-off',
  title: 'Sign-up that offers passwords only',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'The app has passkeys, security keys, email links and SMS codes on, but new accounts need a password. The sign-up form hides every passwordless button, for email and for phone.',
  summary: 'New accounts need a password, so the sign-up form hides every passwordless button.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/magic-links#step-3-decide-whether-a-new-email-may-register',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'internal', strategy: { identity: 'phone', challenge: 'password', transport: 'none' } },
        { type: 'internal', strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' } },
        { type: 'internal', strategy: { identity: 'phone', challenge: 'otp', transport: 'sms' } },
        { type: 'passkey', strategy: {} },
      ],
      security_keys: 'sign_in',
      registration_allowed: true,
      passwordless_registration_allowed: false,
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['registration-flags.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    registrations = await answerPosts(page, '/auth/register', answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-up form, password only',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
        await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: /^Sign Up with/ })).toHaveCount(0);
      },
    },
    {
      title: 'Switch to a phone number, still password only',
      run: async (page) => {
        await page.getByRole('button', { name: 'Use phone' }).click();
        await expect(page.getByLabel('Phone number', { exact: true })).toBeVisible();
        await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: /^Sign Up with/ })).toHaveCount(0);
      },
    },
    {
      title: 'Switch back and type the email and password',
      run: async (page) => {
        await page.getByRole('button', { name: 'Use email' }).click();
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
