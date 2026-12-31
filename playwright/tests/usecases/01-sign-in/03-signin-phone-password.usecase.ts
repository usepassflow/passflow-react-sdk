import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, password, tokens } from '../../email-verification.helpers';

const answer = tokens();
const phone = '+14155552671';
let logins: unknown[] = [];

usecase({
  id: 'signin-phone-password',
  title: 'Sign in with a phone number and a password',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The app accepts an email or a phone number. The user switches the form to the phone number, types it with a password and is signed in.',
  summary: 'The user switches the form from email to phone number, types the number and a password, and is signed in.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/password#step-1-turn-on-the-password-strategy',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'internal', strategy: { identity: 'phone', challenge: 'password', transport: 'none' } },
      ],
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['signin.spec.ts', 'security-key-sign-in.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    logins = await answerPosts(page, '/auth/login', answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Use phone', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Switch to the phone number',
      run: async (page) => {
        await page.getByRole('button', { name: 'Use phone', exact: true }).click();
        await expect(page.getByLabel('Phone number', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Use email', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Type the phone number and password',
      run: async (page) => {
        const field = page.getByLabel('Phone number', { exact: true });
        await field.fill('');
        await field.pressSequentially(phone);
        await expect.poll(async () => (await field.inputValue()).replace(/\D/g, '')).toBe(phone.slice(1));
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Sign in',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expectSignedIn(page, answer);
        expect(logins).toEqual([expect.objectContaining({ phone, password })]);
      },
    },
  ],
});
