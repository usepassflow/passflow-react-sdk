import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { passkeyStart, recovered, setUp, started } from '../../account-recovery.helpers';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { keyButton, mockCeremony, stubKeyBrowser } from '../../security-keys.helpers';

const email = 'mailbox@example.com';
const code = '12345678';
const answer = tokens();
let starts: unknown[] = [];
let proofs: unknown[] = [];
let passkeys: unknown[] = [];
let ceremony: Awaited<ReturnType<typeof mockCeremony>>;

usecase({
  id: 'account-recovery',
  title: 'Get back into an account with a new passkey',
  surface: 'sdk',
  family: 'password',
  description:
    'A user who lost the only passkey proves the account with an emailed code and creates a new passkey (simulated here). The old passkeys, security keys and password, and logins with a provider, stop working, and the user logs in with the new one.',
  summary: 'The user lost the only passkey, types a code from an email, creates a new passkey and logs in with it.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/passkeys#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'passkey', strategy: {} }],
      recovery: { email_code: true },
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    account: 'has a verified email address and no second factor',
  },
  tags: ['@passkey'],
  mocksFrom: ['account-recovery.helpers.ts', 'security-keys.helpers.ts'],
  mocks: async (page, config) => {
    await stubKeyBrowser(page, 'signup');
    await stubKeyBrowser(page, 'signin');
    ceremony = await mockCeremony(page, 'signin', answer, 'passkey');
    starts = await answerPosts(page, '/auth/recovery/start', started.json);
    proofs = await answerPosts(page, '/auth/recovery/verify', setUp('passkey').json);
    await answerPosts(page, '/auth/recovery/passkey/start', passkeyStart.json);
    passkeys = await answerPosts(page, '/auth/recovery/passkey/complete', recovered().json);
    await serveApp(page, config.app, { recovery: { methods: ['email_code'] } });
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(keyButton(page, 'signin', 'passkey')).toBeVisible();
      },
    },
    {
      title: 'Choose I have trouble signing in',
      run: async (page) => {
        await page.getByRole('link', { name: 'I have trouble signing in' }).click();
        await expect(page.getByRole('heading', { name: 'Get back into your account' })).toBeVisible();
        await expect(page.getByText('Your old passkeys, security keys and password, and logins with Google or another provider, will stop working.')).toBeVisible();
      },
    },
    {
      title: 'Type the email',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'How can you prove it is you?' })).toBeVisible();
        expect(starts).toEqual([]);
      },
    },
    {
      title: 'Ask for a code by email',
      run: async (page) => {
        await page.getByRole('button', { name: 'Email me a code' }).click();
        await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
        expect(starts).toEqual([expect.objectContaining({ email })]);
      },
    },
    {
      title: 'Type the code from the email',
      run: async (page) => {
        await page.getByRole('textbox').fill(code);
        await expect(page.getByRole('heading', { name: 'Set up a new login' })).toBeVisible();
        await expect(page.getByText('Your old logins stop working')).toBeVisible();
        expect(proofs).toEqual([expect.objectContaining({ method: 'email_code', recovery_id: 'recovery-1', code })]);
      },
    },
    {
      title: 'Create a passkey',
      run: async (page) => {
        await page.getByRole('button', { name: 'Create a passkey' }).click();
        await expect(page.getByRole('heading', { name: 'Your new login is ready' })).toBeVisible();
        await expect(page.getByText('These old logins stopped working: passkeys.')).toBeVisible();
        expect(passkeys).toEqual([expect.objectContaining({ challenge_id: 'passkey-1' })]);
        expect(await page.evaluate(() => localStorage.getItem('access'))).toBeNull();
      },
    },
    {
      title: 'Log in with the new passkey',
      run: async (page) => {
        await page.getByRole('button', { name: 'Log in', exact: true }).click();
        await keyButton(page, 'signin', 'passkey').click();
        await expectSignedIn(page, answer);
        expect(ceremony.completes).toHaveLength(1);
      },
    },
  ],
});
