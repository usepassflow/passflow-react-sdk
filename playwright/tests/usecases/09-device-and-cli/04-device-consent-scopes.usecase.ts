import { expect } from '../../../fixture';
import { DEVICE_CODE, devicePage, OPENID_SCOPE, scopeClaims, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { password } from '../../email-verification.helpers';

let sent: Awaited<ReturnType<typeof devicePage>>;

usecase({
  id: 'device-consent-scopes',
  title: 'Choose what a command-line client gets',
  surface: 'hosted',
  ownServer: true,
  family: 'hosted',
  description:
    'A command-line client asks for the email address and the phone number. The device page lists the claims each permission gives the client. The user turns off the phone number, signs in and approves, and the client gets only what was left on.',
  summary: 'The device page lists what the client asks for, and the user turns off the phone number before approving.',
  docsSection: 'OAuth and OIDC',
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#which-screen-the-user-sees',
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
      },
      device_authorization: { scope: 'openid email phone' },
    },
    url: '<server>/oidc/device?user_code=<code>',
  },
  mocksFrom: ['device-claims-flow.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    sent = await devicePage(page, {
      mode: 'consent',
      app_id: 'acme-portal',
      scopes: ['openid', 'email', 'phone'],
      scope_metadata: [
        OPENID_SCOPE,
        { scope: 'email', label: 'See your email address', description: '', required: false },
        { scope: 'phone', label: 'See your phone number', description: '', required: false },
      ],
      claims: [
        ...scopeClaims('email', ['email', 'email_verified']),
        ...scopeClaims('phone', ['phone_number', 'phone_number_verified']),
      ],
    });
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the link and see what the client asks for',
      run: async (page) => {
        await page.goto(`/oidc/device?user_code=${DEVICE_CODE}`);
        await expect(page.getByRole('heading', { name: 'Approve sign-in to Acme CLI' })).toBeVisible();
        await expect(page.getByText(DEVICE_CODE, { exact: true })).toBeVisible();
        // openid is required, so it has no switch.
        await expect(page.getByRole('switch')).toHaveCount(2);
        await expect(page.getByRole('switch', { name: 'See your email address' })).toBeChecked();
        await expect(page.getByRole('switch', { name: 'See your phone number' })).toBeChecked();
        await expect(page.getByTestId('access-scope-phone').getByRole('listitem')).toHaveText([
          'phone_number',
          'phone_number_verified',
        ]);
      },
    },
    {
      title: 'Turn off the phone number',
      run: async (page) => {
        await page.getByText('See your phone number', { exact: true }).click();
        await expect(page.getByRole('switch', { name: 'See your phone number' })).not.toBeChecked();
        await expect(page.getByTestId('access-scope-phone').getByRole('listitem')).toHaveCount(0);
        await expect(page.getByTestId('access-scope-email').getByRole('listitem')).toHaveText(['email', 'email_verified']);
      },
    },
    {
      title: 'Type the email and password',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled();
        expect(sent.approvals).toEqual([]);
      },
    },
    {
      title: 'Approve',
      run: async (page) => {
        await page.getByRole('button', { name: 'Approve', exact: true }).click();
        await expect(page.getByRole('heading', { name: "You're signed in to Acme CLI" })).toBeVisible();
        expect(sent.signIns).toEqual([
          { csrf: 'device-csrf', method: 'password', email: 'mailbox@example.com', password, user_code: DEVICE_CODE },
        ]);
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
