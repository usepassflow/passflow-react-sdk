import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { keyButton, mailbox, mockCeremony, stubKeyBrowser } from '../../security-keys.helpers';

const answer = tokens();
let ceremony: Awaited<ReturnType<typeof mockCeremony>>;

usecase({
  id: 'signup-security-key',
  title: 'Sign up with a security key',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'A new user types an email and creates a credential on a hardware security key, with no password. The key does not say who the user is, so the form asks for the email first.',
  summary: 'A new user types an email and creates the account on a hardware security key, with no password.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/security-keys#step-4-allow-sign-in-with-a-security-key',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'passkey', strategy: {} },
      ],
      security_keys: 'sign_in',
      registration_allowed: true,
      passwordless_registration_allowed: true,
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  tags: ['@security-key'],
  mocksFrom: ['security-keys.helpers.ts', 'security-key-sign-in.spec.ts'],
  mocks: async (page, config) => {
    await stubKeyBrowser(page, 'signup');
    ceremony = await mockCeremony(page, 'signup', answer, 'webauthn');
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-up form',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(keyButton(page, 'signup', 'webauthn')).toBeVisible();
      },
    },
    {
      title: 'Type the email',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill(mailbox);
        await expect(keyButton(page, 'signup')).toBeEnabled();
      },
    },
    {
      title: 'Create the credential on the security key, signed in',
      run: async (page) => {
        await keyButton(page, 'signup').click();
        await expectSignedIn(page, answer);
        expect(ceremony.starts).toEqual([expect.objectContaining({ email: mailbox })]);
        expect(ceremony.completes).toHaveLength(1);
      },
    },
  ],
});
