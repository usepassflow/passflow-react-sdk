import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { keyButton, mockCeremony, stubKeyBrowser } from '../../security-keys.helpers';

const answer = tokens();

catalogueEntry({
  id: 'signin-forced-passwordless',
  title: 'Sign-in form that opens in passwordless mode',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The form opens with the Passwordless experience switch on: the passkey button, and no email or password field. It is a display setting: the user can turn the switch off, and the server still accepts passwords.',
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
    props: { PassflowFlow: { pathPrefix: '/web' } },
  },
  tags: ['@passkey'],
  mocksFrom: ['signin.spec.ts', 'security-keys.helpers.ts'],
  mocks: async (page, config) => {
    await stubKeyBrowser(page, 'signin');
    await mockCeremony(page, 'signin', answer, 'passkey');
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
      title: 'Sign in with the passkey',
      run: async (page) => {
        await keyButton(page, 'signin', 'passkey').click();
        await expectSignedIn(page, answer);
      },
    },
  ],
});
