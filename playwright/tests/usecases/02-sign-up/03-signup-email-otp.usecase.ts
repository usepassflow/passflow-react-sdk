import { expect } from '../../../fixture';
import { codeSignIn, expectCodeSignUp, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn } from '../../email-verification.helpers';
import { OTP, tokens } from '../../passwordless-approval.helpers';

const answer = tokens();
let sent: Awaited<ReturnType<typeof codeSignIn>>;

usecase({
  id: 'signup-email-otp',
  title: 'Sign up with an emailed code',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'A new user types only an email and asks for a code. Passflow emails six digits, and typing them creates the account and signs the user in.',
  summary: 'A new user types only an email, and the emailed code creates the account and signs the user in.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/email-one-time-code#step-1-turn-on-the-email-code',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'internal', strategy: { identity: 'email', challenge: 'otp', transport: 'email' } },
      ],
      registration_allowed: true,
      passwordless_registration_allowed: true,
      redirect_urls: ['<app-address>'],
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['passwordless-approval.helpers.ts', 'signup.spec.ts', 'validate.spec.ts'],
  mocks: async (page, config) => {
    sent = await codeSignIn(page, answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-up form',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(page.getByRole('button', { name: 'Sign Up with email code', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Ask for a code by email',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByRole('button', { name: 'Sign Up with email code', exact: true }).click();
        await expect(page.getByText('Verify your email', { exact: true })).toBeVisible();
        await expect(page.getByText('We sent a code to your email address', { exact: true })).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        await expectCodeSignUp(page, sent.starts, { email: 'mailbox@example.com' });
      },
    },
    {
      title: 'Type the code from the email, signed in',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially(OTP);
        await expectSignedIn(page, answer);
        expect(sent.completes).toEqual([expect.objectContaining({ challenge_id: 'code-row', otp: OTP })]);
      },
    },
  ],
});
