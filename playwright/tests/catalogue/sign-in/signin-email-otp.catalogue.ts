import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { expectSignedIn } from '../../email-verification.helpers';
import { expiresAt, OTP, setupPasswordless, successUrl, tokens } from '../../passwordless-approval.helpers';

const answer = tokens();
let starts: Record<string, unknown>[] = [];
let completes: Record<string, unknown>[] = [];

catalogueEntry({
  id: 'signin-email-otp',
  title: 'Sign in with an emailed code',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The user types an email and asks for a code instead of a password. Passflow emails six digits, and typing them signs the user in.',
  docs: 'https://docs.usepassflow.com/guides/authentication/magic-links#sign-in-with-a-one-time-code',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'internal', strategy: { identity: 'email', challenge: 'otp', transport: 'email' } },
      ],
      redirect_urls: ['<app-address>'],
    },
    props: { PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['passwordless-approval.helpers.ts', 'validate.spec.ts', 'otp-screens-a11y.spec.ts'],
  mocks: async (page, config) => {
    starts = [];
    completes = [];
    await setupPasswordless(page, { magic: false });
    await page.route(
      (url) => url.pathname === '/auth/passwordless/start',
      (route) => {
        starts.push(route.request().postDataJSON());
        return route.fulfill({ json: { challenge_id: 'email-code-row', expires_at: expiresAt } });
      },
    );
    // The start names no address, so the server answers with the app's first one from redirect_urls.
    await page.route(
      (url) => url.pathname === '/auth/passwordless/complete',
      (route) => {
        completes.push(route.request().postDataJSON());
        return route.fulfill({ json: { ...answer, redirect_url: successUrl } });
      },
    );
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByRole('button', { name: 'Sign In with email code', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Ask for a code by email',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByRole('button', { name: 'Sign In with email code', exact: true }).click();
        await expect(page.getByText('Verify your email', { exact: true })).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        expect(starts).toEqual([expect.objectContaining({ email: 'mailbox@example.com', challenge_type: 'otp' })]);
      },
    },
    {
      title: 'Type the code from the email, signed in',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially(OTP);
        await expectSignedIn(page, answer);
        expect(completes).toEqual([expect.objectContaining({ challenge_id: 'email-code-row', otp: OTP })]);
      },
    },
  ],
});
