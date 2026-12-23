import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { password } from '../../email-verification.helpers';

const userCode = 'WDJB-MJHT';
const appId = 'acme-cli';
let approvals: unknown[] = [];

catalogueEntry({
  id: 'device-consent',
  title: 'Device sign-in: confirm the code (consent mode)',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A command-line app shows a code. The user opens the page on another device, checks that the code matches, signs in and approves in one step.',
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#which-screen-the-user-sees',
  config: {
    app: {
      type: 'cli',
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      cli_settings: { allow_qr_device_code: true },
    },
    url: '<server>/oidc/device?user_code=<code>',
  },
  // The page's own requests have no runtime spec: their shapes are the hook's (src/hooks/use-device-verify.ts).
  mocksFrom: ['email-verification.helpers.ts'],
  mocks: async (page, config) => {
    approvals = [];
    await page.route(
      (url) => url.pathname === '/oidc/device/info',
      (route) =>
        route.fulfill({
          json: {
            mode: 'consent',
            user_code: userCode,
            app_name: 'Acme CLI',
            app_id: appId,
            resources: [],
            scopes: ['openid'],
            scope_metadata: [{ scope: 'openid', label: 'Sign you in', description: 'Confirm who you are' }],
            csrf_token: 'device-csrf',
            methods: { password: true, passkey: false },
            bot_mode: 'bot_friendly',
          },
        }),
    );
    await page.route(
      (url) => url.pathname === '/oidc/device/authenticate',
      (route) => route.fulfill({ json: { approval_ticket: 'approval-ticket', email: 'mailbox@example.com' } }),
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
        await expect(page.getByRole('heading', { name: 'Approve sign-in to Acme CLI' })).toBeVisible();
        await expect(page.getByText(userCode, { exact: true })).toBeVisible();
      },
    },
    {
      title: 'Check the code and type the email and password',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled();
        expect(approvals).toEqual([]);
      },
    },
    {
      title: 'Approve',
      run: async (page) => {
        await page.getByRole('button', { name: 'Approve', exact: true }).click();
        await expect(page.getByRole('heading', { name: "You're signed in to Acme CLI" })).toBeVisible();
        await expect(page.getByText('You can close this page.')).toBeVisible();
        expect(approvals).toEqual([{ approval_ticket: 'approval-ticket', user_code: userCode }]);
      },
    },
  ],
});
