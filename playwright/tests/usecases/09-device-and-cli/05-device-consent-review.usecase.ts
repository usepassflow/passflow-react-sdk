import { expect } from '../../../fixture';
import { DEVICE_CODE, devicePage, OPENID_SCOPE, scopeClaims, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { password } from '../../email-verification.helpers';

const emailClaims = scopeClaims('email', ['email', 'email_verified']);
let sent: Awaited<ReturnType<typeof devicePage>>;

usecase({
  id: 'device-consent-review',
  title: 'Review what a sign-in hook adds',
  surface: 'hosted',
  ownServer: true,
  family: 'hosted',
  description:
    'A sign-in hook adds a claim that the device page could not show before it knew the user. After the user signs in, the page does not approve at once: it shows the full list and waits for a second Approve.',
  summary: 'After the sign-in the device page lists a claim the hook added and waits for a second Approve.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/sign-in-hooks#step-1-turn-the-hook-on-for-the-app',
  config: {
    // The Passflow app the person logs in with, which is the default login app. The OAuth app only asks.
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
    },
    server: { login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>' } } },
    resources: {
      oauth_app: {
        type: 'cli',
        cli_settings: { allow_qr_device_code: true },
        oidc_settings: { first_party: false },
        sign_in_hooks: { url: 'https://hooks.example.com/passflow', enabled: ['token_claims'] },
      },
      device_authorization: { scope: 'openid email' },
    },
    url: '<server>/oidc/device?user_code=<code>',
    account:
      'gets the claim "plan" from the hook, described as "Your subscription plan"; the OAuth app has a generated hook secret, which the server requires before it turns an event on',
  },
  mocksFrom: ['device-claims-flow.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    sent = await devicePage(
      page,
      {
        mode: 'consent',
        app_id: 'acme-portal',
        scopes: ['openid', 'email'],
        scope_metadata: [OPENID_SCOPE, { scope: 'email', label: 'See your email address', description: '', required: false }],
        claims: emailClaims,
      },
      {
        approval_ticket: 'approval-ticket',
        email: 'mailbox@example.com',
        device_mode: 'consent',
        claims: [...emailClaims, { entry: 'claim:plan', name: 'plan', kind: 'custom', description: 'Your subscription plan' }],
        required_scopes: ['openid'],
      },
    );
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the link from the terminal',
      run: async (page) => {
        await page.goto(`/oidc/device?user_code=${DEVICE_CODE}`);
        await expect(page.getByRole('heading', { name: 'Approve sign-in to Acme CLI' })).toBeVisible();
        await expect(page.getByTestId('access-scope-email').getByRole('listitem')).toHaveText(['email', 'email_verified']);
        await expect(page.getByText('This service will receive')).toHaveCount(0);
      },
    },
    {
      title: 'Sign in with Approve, and see the added claim',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await page.getByRole('button', { name: 'Approve', exact: true }).click();
        await expect(page.getByText('Not approved yet. Review the access below.')).toBeVisible();
        await expect(page.getByTestId('access-scope-email').getByRole('listitem')).toHaveText(['email', 'email_verified']);
        await expect(page.getByRole('list', { name: 'This service will receive' })).toHaveText('Your subscription plan');
        await expect(page.getByRole('button', { name: 'Approve this device', exact: true })).toBeEnabled();
        expect(sent.signIns).toEqual([
          { csrf: 'device-csrf', method: 'password', email: 'mailbox@example.com', password, user_code: DEVICE_CODE },
        ]);
        expect(sent.approvals).toEqual([]);
      },
    },
    {
      title: 'Check the list and approve the device',
      run: async (page) => {
        await page.getByRole('button', { name: 'Approve this device', exact: true }).click();
        await expect(page.getByRole('heading', { name: "You're signed in to Acme CLI" })).toBeVisible();
        expect(sent.signIns).toHaveLength(1);
        expect(sent.approvals).toEqual([
          {
            csrf: 'device-csrf',
            approval_ticket: 'approval-ticket',
            granted_scopes: ['openid', 'email'],
            user_code: DEVICE_CODE,
          },
        ]);
      },
    },
  ],
});
