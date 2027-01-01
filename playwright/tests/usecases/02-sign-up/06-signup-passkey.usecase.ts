import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { keyButton, mockCeremony, stubKeyBrowser } from '../../security-keys.helpers';

const answer = tokens();
let ceremony: Awaited<ReturnType<typeof mockCeremony>>;

usecase({
  id: 'signup-passkey',
  title: 'Sign up with a passkey',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'A new user creates a passkey on the device and is signed in to the new account. The form needs no email and no password for it.',
  summary: 'A new user creates a passkey on the device and is signed in, with no email and no password.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/passkeys#step-3-open-the-login-screen-from-your-app',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'passkey', strategy: {} },
      ],
      registration_allowed: true,
      passwordless_registration_allowed: true,
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  tags: ['@passkey'],
  mocksFrom: ['security-keys.helpers.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    await stubKeyBrowser(page, 'signup');
    ceremony = await mockCeremony(page, 'signup', answer, 'passkey');
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-up form',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(keyButton(page, 'signup', 'passkey')).toBeVisible();
      },
    },
    {
      title: 'Create the passkey, signed in',
      run: async (page) => {
        await keyButton(page, 'signup', 'passkey').click();
        await expectSignedIn(page, answer);
        expect(ceremony.starts).toHaveLength(1);
        expect(ceremony.starts[0]).not.toHaveProperty('email');
        expect(ceremony.completes).toHaveLength(1);
      },
    },
  ],
});
