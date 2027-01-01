import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { codeInput, codeStep, expectSignedIn, jwt, tokens } from '../../email-verification.helpers';
import { keyButton, mockCeremony, stubKeyBrowser } from '../../security-keys.helpers';
import { passkeyPrompts } from '../../two-factor-passkey.helpers';

// The code screen names this address masked, as the shared code step does: a***@example.com.
const email = 'anna@example.com';
const answer = { ...tokens(), id_token: jwt({ type: 'id_token', email }) };
let ceremony: Awaited<ReturnType<typeof mockCeremony>>;
let validations: unknown[] = [];

usecase({
  id: 'signup-passkey-proven-email',
  title: 'Sign up with a passkey and a verified email',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'The app offers only passkeys and admits only people with an email from its domain. The form asks for the email address before the passkey, and the user is signed in after typing the emailed code.',
  summary:
    'The app admits only people with an email from its domain, so the form asks for the email before the passkey, and the user types the emailed code.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/passkeys#step-3-open-the-login-screen-from-your-app',
  config: {
    app: {
      auth_strategies: [{ type: 'passkey', strategy: {} }],
      registration_allowed: true,
      passwordless_registration_allowed: true,
      registration_email_domains: ['example.com'],
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  tags: ['@passkey'],
  mocksFrom: ['security-keys.helpers.ts', 'email-verification.helpers.ts', 'passkey-sign-up-email.spec.ts'],
  mocks: async (page, config) => {
    await stubKeyBrowser(page, 'signup');
    ceremony = await mockCeremony(page, 'signup', codeStep('passkey-challenge'), 'passkey');
    validations = await answerPosts(page, '/auth/validate', answer);
    await serveApp(page, config.app, { registration_requires_proven_email: true });
  },
  steps: [
    {
      title: 'Open the sign-up form',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
        await expect(keyButton(page, 'signup', 'passkey')).toBeVisible();
      },
    },
    {
      title: 'Press the button without an email',
      run: async (page) => {
        await keyButton(page, 'signup', 'passkey').click();
        await expect(page.getByText('Email is required', { exact: true })).toBeVisible();
        expect(ceremony.starts).toEqual([]);
        expect(await passkeyPrompts(page)).toBe(0);
      },
    },
    {
      title: 'Type the email and create the passkey',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill(email);
        await keyButton(page, 'signup', 'passkey').click();
        await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
        await expect(codeInput(page)).toBeVisible();
        expect(ceremony.starts).toEqual([expect.objectContaining({ email })]);
        expect(ceremony.completes).toHaveLength(1);
      },
    },
    {
      title: 'Type the code, signed in',
      run: async (page) => {
        await codeInput(page).fill('123456');
        await expectSignedIn(page, answer);
        expect(validations).toEqual([expect.objectContaining({ challenge_id: 'passkey-challenge', otp: '123456' })]);
      },
    },
  ],
});
