import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { keyButton, mockCeremony, stubKeyBrowser } from '../../security-keys.helpers';

const answer = tokens();
let ceremony: Awaited<ReturnType<typeof mockCeremony>>;

usecase({
  id: 'signin-passkey',
  title: 'Sign in with a passkey',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The user chooses the passkey button and types nothing. The browser asks for the passkey (simulated here), and the user is signed in.',
  summary: 'The user chooses the passkey button, types nothing, and is signed in once the browser checks the passkey.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/passkeys#how-it-works',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'passkey', strategy: {} },
      ],
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  tags: ['@passkey'],
  mocksFrom: ['security-keys.helpers.ts', 'signin.spec.ts'],
  mocks: async (page, config) => {
    await stubKeyBrowser(page, 'signin');
    ceremony = await mockCeremony(page, 'signin', answer, 'passkey');
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
        await expect(keyButton(page, 'signin', 'passkey')).toBeEnabled();
      },
    },
    {
      title: 'Sign in with the passkey',
      run: async (page) => {
        await keyButton(page, 'signin', 'passkey').click();
        await expectSignedIn(page, answer);
        expect(ceremony.starts).toHaveLength(1);
        for (const field of ['email', 'phone', 'username']) expect(ceremony.starts[0]).not.toHaveProperty(field);
        expect(ceremony.completes).toHaveLength(1);
      },
    },
  ],
});
