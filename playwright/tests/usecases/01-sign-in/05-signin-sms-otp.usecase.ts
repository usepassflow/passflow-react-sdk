import { expect } from '../../../fixture';
import { codeSignIn, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn } from '../../email-verification.helpers';
import { OTP, tokens, WRONG_CODE_COPY, WRONG_OTP } from '../../passwordless-approval.helpers';

const answer = tokens();
const phone = '+14155552671';
let sent: Awaited<ReturnType<typeof codeSignIn>>;

usecase({
  id: 'signin-sms-otp',
  title: 'Sign in with a texted code',
  surface: 'sdk',
  family: 'sign-in',
  description: 'The user types a phone number, Passflow texts six digits to it, and typing them signs the user in.',
  summary: 'The user types a phone number and signs in with the six digits Passflow texts to it.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/sms-sign-in#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'phone', challenge: 'otp', transport: 'sms' } }],
      redirect_urls: ['<app-address>'],
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['passwordless-approval.helpers.ts', 'validate.spec.ts', 'security-key-sign-in.spec.ts'],
  mocks: async (page, config) => {
    sent = await codeSignIn(page, answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByLabel('Phone number', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Sign In with SMS code', exact: true })).toBeVisible();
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
        await expect(page.getByRole('button', { name: 'Sign In with SMS code', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Ask for a code by text message',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign In with SMS code', exact: true }).click();
        await expect(page.getByText('Verify your phone', { exact: true })).toBeVisible();
        await expect(page.getByText('We sent a code to your phone number', { exact: true })).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        expect(sent.starts).toEqual([expect.objectContaining({ phone, challenge_type: 'otp' })]);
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
      title: 'Type the code from the text message, signed in',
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
