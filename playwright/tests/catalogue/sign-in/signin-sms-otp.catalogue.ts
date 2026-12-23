import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { expectSignedIn } from '../../email-verification.helpers';
import { expiresAt, OTP, setupPasswordless, successUrl, tokens } from '../../passwordless-approval.helpers';

const answer = tokens();
const phone = '+14155552671';
let starts: Record<string, unknown>[] = [];
let completes: Record<string, unknown>[] = [];

catalogueEntry({
  id: 'signin-sms-otp',
  title: 'Sign in with a texted code',
  surface: 'sdk',
  family: 'sign-in',
  description: 'The user types a phone number, Passflow texts six digits to it, and typing them signs the user in.',
  docs: 'https://docs.usepassflow.com/guides/authentication/sms-sign-in',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'phone', challenge: 'otp', transport: 'sms' } }],
      redirect_urls: ['<app-address>'],
    },
    props: { PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['passwordless-approval.helpers.ts', 'validate.spec.ts', 'security-key-sign-in.spec.ts'],
  mocks: async (page, config) => {
    starts = [];
    completes = [];
    await setupPasswordless(page, { magic: false });
    await page.route(
      (url) => url.pathname === '/auth/passwordless/start',
      (route) => {
        starts.push(route.request().postDataJSON());
        return route.fulfill({ json: { challenge_id: 'sms-code-row', expires_at: expiresAt } });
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
        await expect(page.getByLabel('Phone number', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Sign In with SMS code', exact: true })).toBeVisible();
        await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
      },
    },
    {
      title: 'Type the phone number',
      run: async (page) => {
        const field = page.getByLabel('Phone number', { exact: true });
        await field.fill('');
        await field.pressSequentially(phone);
        await expect.poll(async () => (await field.inputValue()).replace(/\D/g, '')).toBe(phone.slice(1));
        await expect(page.getByRole('button', { name: 'Sign In with SMS code', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Ask for a code by text message',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign In with SMS code', exact: true }).click();
        await expect(page.getByText('Verify your phone', { exact: true })).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        expect(starts).toEqual([expect.objectContaining({ phone, challenge_type: 'otp' })]);
      },
    },
    {
      title: 'Type the code from the text message, signed in',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially(OTP);
        await expectSignedIn(page, answer);
        expect(completes).toEqual([expect.objectContaining({ challenge_id: 'sms-code-row', otp: OTP })]);
      },
    },
  ],
});
