import { expect } from '../../../fixture';
import { codeSignIn, expectCodeSignUp, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn } from '../../email-verification.helpers';
import { OTP, tokens } from '../../passwordless-approval.helpers';

const answer = tokens();
const phone = '+14155552671';
let sent: Awaited<ReturnType<typeof codeSignIn>>;

usecase({
  id: 'signup-sms-otp',
  title: 'Sign up with a texted code',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'A new user types only a phone number. Passflow texts six digits to it, and typing them creates the account and signs the user in.',
  summary: 'A new user types only a phone number, and the texted code creates the account and signs the user in.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/sms-sign-in#step-1-turn-on-phone-sign-in',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'phone', challenge: 'otp', transport: 'sms' } }],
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
        await expect(page.getByLabel('Phone number', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Sign Up with SMS code', exact: true })).toBeVisible();
        await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
      },
    },
    {
      title: 'Type the phone number',
      run: async (page) => {
        const field = page.getByLabel('Phone number', { exact: true });
        await field.fill('');
        await field.pressSequentially(phone);
        await expect.poll(async () => (await field.inputValue()).replace(/\D/g, '')).toBe(phone.slice(1));
        await expect(page.getByRole('button', { name: 'Sign Up with SMS code', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Ask for a code by text message',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign Up with SMS code', exact: true }).click();
        await expect(page.getByText('Verify your phone', { exact: true })).toBeVisible();
        await expect(page.getByText('We sent a code to your phone number', { exact: true })).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        await expectCodeSignUp(page, sent.starts, { phone });
      },
    },
    {
      title: 'Type the code from the text message, signed in',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially(OTP);
        await expectSignedIn(page, answer);
        expect(sent.completes).toEqual([expect.objectContaining({ challenge_id: 'code-row', otp: OTP })]);
      },
    },
  ],
});
