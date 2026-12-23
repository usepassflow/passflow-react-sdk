import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { password } from '../../email-verification.helpers';

const userCode = 'WDJB-MJHT';
const appId = 'acme-cli';
let secondFactors: unknown[] = [];
let approvals: unknown[] = [];

catalogueEntry({
  id: 'device-full-login-2fa',
  title: 'Device sign-in: sign in with a second factor',
  surface: 'hosted',
  family: 'hosted',
  description:
    'The user opens the link of a command-line app, signs in with a password and types the code from an authenticator app. Only then can the user approve the device.',
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#which-screen-the-user-sees',
  config: {
    app: {
      type: 'cli',
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      cli_settings: { allow_qr_device_code: false, allow_qr_full_login: true },
      two_factor_settings: { policy: 'required', enabled_methods: ['totp', 'recovery_codes'] },
    },
    url: '<server>/oidc/device?user_code=<code>',
    account: 'has an authenticator app set up',
  },
  // The page's own requests have no runtime spec: their shapes are the hook's (src/hooks/use-device-verify.ts).
  mocksFrom: ['email-verification.helpers.ts'],
  mocks: async (page, config) => {
    secondFactors = [];
    approvals = [];
    await page.route(
      (url) => url.pathname === '/oidc/device/info',
      (route) =>
        route.fulfill({
          json: {
            mode: 'full_login',
            user_code: userCode,
            app_name: 'Acme CLI',
            app_id: appId,
            resources: [],
            scopes: ['openid'],
            scope_metadata: [{ scope: 'openid', label: 'Confirm who you are', description: "Lets the app know it's you" }],
            csrf_token: 'device-csrf',
            methods: { password: true, passkey: false },
            bot_mode: 'bot_friendly',
          },
        }),
    );
    await page.route(
      (url) => url.pathname === '/oidc/device/authenticate',
      (route) =>
        route.fulfill({
          json: {
            approval_ticket: 'first-factor-ticket',
            email: 'mailbox@example.com',
            second_factor_required: true,
            second_factor_methods: ['totp', 'recovery_codes'],
            totp_digits: 6,
          },
        }),
    );
    await page.route(
      (url) => url.pathname === '/oidc/device/second-factor',
      (route) => {
        secondFactors.push(route.request().postDataJSON());
        return route.fulfill({ json: { approval_ticket: 'both-factors-ticket' } });
      },
    );
    await page.route(
      (url) => url.pathname === '/oidc/device/approve',
      (route) => {
        approvals.push(route.request().postDataJSON());
        return route.fulfill({ json: {} });
      },
    );
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the link from the terminal',
      run: async (page) => {
        await page.goto(`/oidc/device?user_code=${userCode}`);
        await expect(page.getByRole('heading', { name: 'Sign in to approve Acme CLI' })).toBeVisible();
        await expect(page.getByText(userCode, { exact: true })).toBeVisible();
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
      },
    },
    {
      title: 'Type the authenticator code',
      run: async (page) => {
        await page.getByLabel('Authenticator code').pressSequentially('123456');
        await expect(page.getByRole('heading', { name: 'Approve sign-in to Acme CLI' })).toBeVisible();
        await expect(page.getByText(userCode, { exact: true })).toBeVisible();
        expect(secondFactors).toEqual([
          { approval_ticket: 'first-factor-ticket', method: 'totp', code: '123456', user_code: userCode },
        ]);
        expect(approvals).toEqual([]);
      },
    },
    {
      title: 'Check the code and approve the device',
      run: async (page) => {
        await page.getByRole('button', { name: 'Approve this device', exact: true }).click();
        await expect(page.getByRole('heading', { name: "You're signed in to Acme CLI" })).toBeVisible();
        await expect(page.getByText('You can close this page.')).toBeVisible();
        expect(approvals).toEqual([{ approval_ticket: 'both-factors-ticket', user_code: userCode }]);
      },
    },
  ],
});
