import { expect } from '../../../fixture';
import { DEVICE_CODE, devicePage, devicePosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { password } from '../../email-verification.helpers';

let secondFactors: unknown[] = [];
let sent: Awaited<ReturnType<typeof devicePage>>;

usecase({
  id: 'device-full-login-2fa',
  title: 'Sign in a command-line app with a second factor',
  surface: 'hosted',
  family: 'hosted',
  description:
    'The user opens the link of a command-line app, signs in with a password and types the code from an authenticator app. Only then can the user approve the device.',
  summary: 'The user signs in with a password and an authenticator code before approving the device.',
  docsSection: 'OAuth and OIDC',
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#which-screen-the-user-sees',
  config: {
    app: {
      type: 'cli',
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      cli_settings: { allow_qr_device_code: false, allow_qr_full_login: true },
      two_factor_settings: { policy: 'required', enabled_methods: ['totp'] },
    },
    url: '<server>/oidc/device?user_code=<code>',
    account: 'has an authenticator app set up',
  },
  mocksFrom: ['device-claims-flow.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    sent = await devicePage(
      page,
      { mode: 'full_login' },
      {
        approval_ticket: 'first-factor-ticket',
        email: 'mailbox@example.com',
        device_mode: 'full_login',
        second_factor_required: true,
        second_factor_methods: ['totp', 'recovery_codes'],
        totp_digits: 6,
      },
    );
    secondFactors = await devicePosts(page, '/oidc/device/second-factor', {
      approval_ticket: 'both-factors-ticket',
      claims: [],
      required_scopes: ['openid'],
    });
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the link from the terminal',
      run: async (page) => {
        await page.goto(`/oidc/device?user_code=${DEVICE_CODE}`);
        await expect(page.getByRole('heading', { name: 'Sign in to approve Acme CLI' })).toBeVisible();
        await expect(page.getByText(DEVICE_CODE, { exact: true })).toBeVisible();
      },
    },
    {
      title: 'Sign in with email and password',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Two-Factor Authentication' })).toBeVisible();
        await expect(page.getByLabel('Authenticator code')).toBeVisible();
        expect(sent.signIns).toEqual([
          { csrf: 'device-csrf', method: 'password', email: 'mailbox@example.com', password, user_code: DEVICE_CODE },
        ]);
      },
    },
    {
      title: 'Type the authenticator code',
      run: async (page) => {
        await page.getByLabel('Authenticator code').pressSequentially('123456');
        await expect(page.getByRole('heading', { name: 'Approve sign-in to Acme CLI' })).toBeVisible();
        await expect(page.getByText(DEVICE_CODE, { exact: true })).toBeVisible();
        expect(secondFactors).toEqual([
          {
            csrf: 'device-csrf',
            approval_ticket: 'first-factor-ticket',
            method: 'totp',
            code: '123456',
            user_code: DEVICE_CODE,
          },
        ]);
        expect(sent.approvals).toEqual([]);
      },
    },
    {
      title: 'Check the code and approve the device',
      run: async (page) => {
        await page.getByRole('button', { name: 'Approve this device', exact: true }).click();
        await expect(page.getByRole('heading', { name: "You're signed in to Acme CLI" })).toBeVisible();
        await expect(page.getByText('You can close this page.')).toBeVisible();
        expect(sent.approvals).toEqual([
          { csrf: 'device-csrf', approval_ticket: 'both-factors-ticket', granted_scopes: ['openid'], user_code: DEVICE_CODE },
        ]);
      },
    },
  ],
});
