import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { codeInput, codeStep, expectSignedIn, password, tokens } from '../../email-verification.helpers';

const answer = tokens();
let validations: unknown[] = [];

catalogueEntry({
  id: 'signup-email-verification',
  title: 'Prove the email with a code at sign-up',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'The app requires a verified email. After the sign-up form the server emails a six-digit code, and the account is created only when the user types it.',
  docs: 'https://docs.usepassflow.com/guides/authentication/email-verification#what-the-user-sees',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
      registration_requires_verified_email: true,
    },
    props: { PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['email-verification.helpers.ts', 'email-verification.spec.ts'],
  mocks: async (page, config) => {
    validations = [];
    await page.route(
      (url) => url.pathname === '/auth/register',
      (route) => route.fulfill({ json: codeStep() }),
    );
    await page.route(
      (url) => url.pathname === '/auth/validate',
      (route) => {
        validations.push(route.request().postDataJSON());
        return route.fulfill({ json: answer });
      },
    );
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-up form',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
      },
    },
    {
      title: 'Type the email and password',
      run: async (page) => {
        // The code screen names this address masked, as the shared answer does: a***@example.com.
        await page.getByLabel('Email', { exact: true }).fill('anna@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Sign up and get asked for the emailed code',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
        await expect(codeInput(page)).toBeVisible();
      },
    },
    {
      title: 'Type the code, signed in',
      run: async (page) => {
        await codeInput(page).fill('123456');
        await expectSignedIn(page, answer);
        expect(validations).toEqual([expect.objectContaining({ challenge_id: 'challenge-original', otp: '123456' })]);
      },
    },
  ],
});
