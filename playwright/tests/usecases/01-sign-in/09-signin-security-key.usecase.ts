import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { keyButton, mailbox, mockCeremony, stubKeyBrowser } from '../../security-keys.helpers';

const answer = tokens();
let ceremony: Awaited<ReturnType<typeof mockCeremony>>;

usecase({
  id: 'signin-security-key',
  title: 'Sign in with a security key',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The user types an email, because a security key does not say who holds it, and chooses the security key button. The browser asks for the key (simulated here), and the user is signed in.',
  summary: 'The user types an email first, so Passflow knows whose security key to ask for, then signs in with the key.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/security-keys#step-4-allow-sign-in-with-a-security-key',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'passkey', strategy: {} },
      ],
      security_keys: 'sign_in',
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  tags: ['@security-key'],
  mocksFrom: ['security-keys.helpers.ts', 'security-key-sign-in.spec.ts'],
  mocks: async (page, config) => {
    await stubKeyBrowser(page, 'signin');
    ceremony = await mockCeremony(page, 'signin', answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(keyButton(page, 'signin')).toBeVisible();
        await expect(keyButton(page, 'signin')).toBeDisabled();
      },
    },
    {
      title: 'Type the email',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill(mailbox);
        await expect(keyButton(page, 'signin')).toBeEnabled();
      },
    },
    {
      title: 'Sign in with the security key',
      run: async (page) => {
        await keyButton(page, 'signin').click();
        await expectSignedIn(page, answer);
        expect(ceremony.starts).toEqual([expect.objectContaining({ email: mailbox })]);
        expect(ceremony.completes).toHaveLength(1);
      },
    },
  ],
});
