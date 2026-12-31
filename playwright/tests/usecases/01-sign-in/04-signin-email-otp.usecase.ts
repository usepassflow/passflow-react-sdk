import { expect } from '../../../fixture';
import { codeSignIn, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn } from '../../email-verification.helpers';
import { OTP, tokens, WRONG_CODE_COPY, WRONG_OTP } from '../../passwordless-approval.helpers';

const answer = tokens();
let sent: Awaited<ReturnType<typeof codeSignIn>>;

usecase({
  id: 'signin-email-otp',
  title: 'Sign in with an emailed code',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The user types an email and asks for a code instead of a password. Passflow emails six digits, and typing them signs the user in.',
  summary: 'The user types an email, asks for a code instead of a password, and types the six digits Passflow emails.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/magic-links#sign-in-with-a-one-time-code',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'internal', strategy: { identity: 'email', challenge: 'otp', transport: 'email' } },
      ],
      redirect_urls: ['<app-address>'],
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['passwordless-approval.helpers.ts', 'validate.spec.ts', 'otp-screens-a11y.spec.ts'],
  mocks: async (page, config) => {
    sent = await codeSignIn(page, answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByRole('button', { name: 'Sign In with email code', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Ask for a code by email',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByRole('button', { name: 'Sign In with email code', exact: true }).click();
        await expect(page.getByText('Verify your email', { exact: true })).toBeVisible();
        await expect(page.getByText('We sent a code to your email address', { exact: true })).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        expect(sent.starts).toEqual([expect.objectContaining({ email: 'mailbox@example.com', challenge_type: 'otp' })]);
      },
    },
    {
      title: 'Type a wrong code',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially(WRONG_OTP);
        await expect(page.getByText(WRONG_CODE_COPY, { exact: true })).toBeVisible();
        expect(sent.completes).toEqual([expect.objectContaining({ challenge_id: 'code-row', otp: WRONG_OTP })]);
      },
    },
    {
      title: 'Type the code from the email, signed in',
      run: async (page) => {
        const field = page.getByRole('textbox', { name: 'Verification code', exact: true });
        await expect(field).toHaveValue('');
        await field.pressSequentially(OTP);
        await expectSignedIn(page, answer);
        expect(sent.completes.slice(1)).toEqual([expect.objectContaining({ challenge_id: 'code-row', otp: OTP })]);
      },
    },
  ],
});
