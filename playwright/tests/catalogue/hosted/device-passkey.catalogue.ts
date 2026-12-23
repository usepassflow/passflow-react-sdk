import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { expectedAssertion, passkeyPrompts, publicKeyOptions, stubPasskey } from '../../two-factor-passkey.helpers';

const userCode = 'WDJB-MJHT';
const appId = 'acme-cli';
let signIns: unknown[] = [];
let approvals: unknown[] = [];

catalogueEntry({
  id: 'device-passkey',
  title: 'Device sign-in: approve with a passkey',
  surface: 'hosted',
  family: 'hosted',
  description:
    "The user opens the device page and types the code from the terminal. The browser's passkey prompt opens at once, and the passkey signs the user in and approves the device with no other tap.",
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#which-screen-the-user-sees',
  config: {
    app: {
      type: 'cli',
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'passkey', strategy: {} },
      ],
      cli_settings: { allow_qr_passkey: true },
    },
    url: '<server>/oidc/device',
    account: 'has a passkey',
  },
  // The page's own requests have no runtime spec: their shapes are the hook's (src/hooks/use-device-verify.ts).
  mocksFrom: ['two-factor-passkey.helpers.ts'],
  mocks: async (page, config) => {
    signIns = [];
    approvals = [];
    await stubPasskey(page);
    await page.route(
      (url) => url.pathname === '/oidc/device/info',
      (route) =>
        route.fulfill({
          json: {
            mode: 'passkey',
            // The server sends no user_code in passkey mode.
            app_name: 'Acme CLI',
            app_id: appId,
            resources: [],
            scopes: ['openid'],
            scope_metadata: [{ scope: 'openid', label: 'Confirm who you are', description: "Lets the app know it's you" }],
            csrf_token: 'device-csrf',
            methods: { password: true, passkey: true },
            bot_mode: 'bot_friendly',
          },
        }),
    );
    await page.route(
      (url) => url.pathname === '/oidc/device/passkey/start',
      (route) => route.fulfill({ json: { passkey_challenge_id: 'passkey-row', publicKey: publicKeyOptions } }),
    );
    await page.route(
      (url) => url.pathname === '/oidc/device/authenticate',
      (route) => {
        signIns.push(route.request().postDataJSON());
        return route.fulfill({ json: { approval_ticket: 'approval-ticket', email: 'mailbox@example.com' } });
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
      title: 'Open the device page',
      run: async (page) => {
        await page.goto('/oidc/device');
        await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
        expect(await passkeyPrompts(page)).toBe(0);
      },
    },
    {
      title: 'Type the code from the terminal',
      run: async (page) => {
        await page.getByLabel('Code', { exact: true }).fill(userCode);
        await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Continue and use the passkey',
      run: async (page) => {
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(page.getByRole('heading', { name: "You're signed in to Acme CLI" })).toBeVisible();
        await expect(page.getByText('You can close this page.')).toBeVisible();
        expect(approvals).toEqual([{ approval_ticket: 'approval-ticket', user_code: userCode }]);
        expect(await passkeyPrompts(page)).toBe(1);
        expect(signIns).toHaveLength(1);
        expect(signIns[0]).toMatchObject({
          method: 'passkey',
          passkey_challenge_id: 'passkey-row',
          passkey_data: expectedAssertion,
          user_code: userCode,
        });
      },
    },
  ],
});
