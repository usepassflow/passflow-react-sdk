import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, password, tokens } from '../../email-verification.helpers';
import { keyButton, stubKeyBrowser } from '../../security-keys.helpers';

const answer = tokens();
let logins: unknown[] = [];

usecase({
  id: 'signin-forced-passwordless',
  title: 'Passwordless sign-in shown first',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The form opens with the Passwordless experience switch on: the passkey button, and no email or password field. It is a display setting: the user turns the switch off and signs in with a password.',
  summary: 'The form opens with only the passkey button, and the user turns the switch off to sign in with a password.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication#force_passwordless_login-is-a-display-setting',
  config: {
    app: {
      force_passwordless_login: true,
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'internal', strategy: { identity: 'phone', challenge: 'password', transport: 'none' } },
        { type: 'internal', strategy: { identity: 'phone', challenge: 'otp', transport: 'sms' } },
        { type: 'internal', strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' } },
        { type: 'passkey', strategy: {} },
      ],
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  tags: ['@passkey'],
  mocksFrom: ['signin.spec.ts', 'security-keys.helpers.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    await stubKeyBrowser(page, 'signin');
    logins = await answerPosts(page, '/auth/login', answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form, with no email or password field',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(keyButton(page, 'signin', 'passkey')).toBeEnabled();
        await expect(page.getByRole('switch', { name: 'Passwordless experience' })).toBeChecked();
        await expect(page.getByLabel('Email', { exact: true })).toHaveCount(0);
        await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
      },
    },
    {
      title: 'Turn off the switch to get the password form',
      run: async (page) => {
        await page.getByText('Passwordless experience', { exact: true }).click();
        await expect(page.getByRole('switch', { name: 'Passwordless experience' })).not.toBeChecked();
        await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
        await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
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
      title: 'Sign in with the password',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expectSignedIn(page, answer);
        expect(logins).toEqual([expect.objectContaining({ email: 'mailbox@example.com', password })]);
      },
    },
  ],
});
