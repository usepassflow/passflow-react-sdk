import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, jwt, password, tokens } from '../../email-verification.helpers';

const resetToken = jwt({ type: 'password_reset' });
const answer = tokens();
let changes: { authorization?: string; body: unknown }[] = [];

usecase({
  id: 'password-reset',
  title: 'Set a new password from the link',
  surface: 'sdk',
  family: 'password',
  description:
    'The user opens the reset link from the email and types a new password that meets the listed rules. Saving it signs the user in. An app that does not list this flow sends the link on to the hosted page.',
  summary: 'The user opens the emailed link, types a new password that meets the listed rules, and is signed in.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/reset-password#what-the-user-sees',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      pkce_enabled: false,
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    url: '<app>/web/password/reset?token=<reset-token>',
    account: 'has asked for a reset link that is unused and not expired',
  },
  mocksFrom: ['reset-email-verification.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    changes = [];
    await page.route(
      (url) => url.pathname === '/auth/password/change',
      (route) => {
        changes.push({ authorization: route.request().headers().authorization, body: route.request().postDataJSON() });
        return route.fulfill({ json: answer });
      },
    );
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the reset link',
      run: async (page) => {
        await page.goto(`/web/password/reset?token=${resetToken}`);
        await expect(page.getByRole('heading', { name: 'Reset password' })).toBeVisible();
        await expect(page.getByText('At least 8 characters', { exact: true })).toBeVisible();
      },
    },
    {
      title: 'Type the new password',
      run: async (page) => {
        await page.getByLabel('New password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Save new password', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Save the new password, signed in',
      run: async (page) => {
        await page.getByRole('button', { name: 'Save new password', exact: true }).click();
        await expectSignedIn(page, answer);
        expect(changes).toEqual([{ authorization: `Bearer ${resetToken}`, body: expect.objectContaining({ password }) }]);
      },
    },
  ],
});
