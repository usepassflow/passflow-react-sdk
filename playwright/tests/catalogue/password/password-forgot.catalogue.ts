import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';

const email = 'mailbox@example.com';
let resets: unknown[] = [];

catalogueEntry({
  id: 'password-forgot',
  title: 'Ask for a password reset link',
  surface: 'sdk',
  family: 'password',
  description:
    'The user chooses Forgot Password? on the sign-in form and types an email. The next screen says a link was sent and offers to send it again.',
  docs: 'https://docs.usepassflow.com/guides/authentication/reset-password#what-the-user-sees',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
    },
    props: { PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['forgot-password.spec.ts'],
  mocks: async (page, config) => {
    resets = [];
    await page.route(
      (url) => url.pathname === '/auth/password/reset',
      (route) => {
        resets.push(route.request().postDataJSON());
        return route.fulfill({ json: {} });
      },
    );
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByRole('link', { name: 'Forgot Password?' })).toBeVisible();
      },
    },
    {
      title: 'Choose Forgot Password?',
      run: async (page) => {
        await page.getByRole('link', { name: 'Forgot Password?' }).click();
        await expect(page.getByText('Forgot password?', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Send reset instructions' })).toBeDisabled();
      },
    },
    {
      title: 'Type the email',
      run: async (page) => {
        // By id: the form's label is not tied to the field.
        await page.locator('input#email_or_username').fill(email);
        await expect(page.getByRole('button', { name: 'Send reset instructions' })).toBeEnabled();
      },
    },
    {
      title: 'Send the reset link',
      run: async (page) => {
        await page.getByRole('button', { name: 'Send reset instructions' }).click();
        await expect(page.getByText('Check your email', { exact: true })).toBeVisible();
        await expect(page.getByText(`We sent a link to email address ${email}.`)).toBeVisible();
        await expect(page.getByRole('button', { name: 'Resend email' })).toBeVisible();
        expect(resets).toEqual([expect.objectContaining({ email })]);
      },
    },
  ],
});
