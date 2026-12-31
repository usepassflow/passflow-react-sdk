import { expect } from '../../../fixture';
import { DEVICE_CODE, devicePage, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { password } from '../../email-verification.helpers';

let sent: Awaited<ReturnType<typeof devicePage>>;

usecase({
  id: 'device-full-login',
  title: 'Sign in a command-line app from a phone',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A command-line app shows a code and a link. The user opens the link on a phone and signs in first. A second screen shows the code again, and the user approves the device there.',
  summary: 'The user opens the link on a phone, signs in, checks the code and approves the device.',
  docsSection: 'OAuth and OIDC',
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#which-screen-the-user-sees',
  config: {
    app: {
      type: 'cli',
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      cli_settings: { allow_qr_device_code: false, allow_qr_full_login: true },
    },
    url: '<server>/oidc/device?user_code=<code>',
  },
  mocksFrom: ['device-claims-flow.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    sent = await devicePage(page, { mode: 'full_login' });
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
        await expect(page.getByRole('heading', { name: 'Approve sign-in to Acme CLI' })).toBeVisible();
        await expect(page.getByText(DEVICE_CODE, { exact: true })).toBeVisible();
        expect(sent.signIns).toEqual([
          { csrf: 'device-csrf', method: 'password', email: 'mailbox@example.com', password, user_code: DEVICE_CODE },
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
          { csrf: 'device-csrf', approval_ticket: 'approval-ticket', granted_scopes: ['openid'], user_code: DEVICE_CODE },
        ]);
      },
    },
  ],
});
