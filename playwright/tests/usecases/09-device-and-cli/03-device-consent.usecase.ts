import { expect } from '../../../fixture';
import { DEVICE_CODE, devicePage, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { password } from '../../email-verification.helpers';

let sent: Awaited<ReturnType<typeof devicePage>>;

usecase({
  id: 'device-consent',
  title: 'Confirm the device code',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A command-line app shows a code. The user opens the page on another device, checks that the code matches, signs in and approves in one step.',
  summary: 'The user checks that the code matches, signs in and approves in one step.',
  docsSection: 'OAuth and OIDC',
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#which-screen-the-user-sees',
  config: {
    app: {
      type: 'cli',
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      cli_settings: { allow_qr_device_code: true },
    },
    url: '<server>/oidc/device?user_code=<code>',
  },
  mocksFrom: ['device-claims-flow.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    sent = await devicePage(page, { mode: 'consent' });
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the link from the terminal',
      run: async (page) => {
        await page.goto(`/oidc/device?user_code=${DEVICE_CODE}`);
        await expect(page.getByRole('heading', { name: 'Approve sign-in to Acme CLI' })).toBeVisible();
        await expect(page.getByText(DEVICE_CODE, { exact: true })).toBeVisible();
      },
    },
    {
      title: 'Check the code and type the email and password',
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
        await expect(page.getByText('You can close this page.')).toBeVisible();
        expect(sent.signIns).toEqual([
          { csrf: 'device-csrf', method: 'password', email: 'mailbox@example.com', password, user_code: DEVICE_CODE },
        ]);
        expect(sent.approvals).toEqual([
          { csrf: 'device-csrf', approval_ticket: 'approval-ticket', granted_scopes: ['openid'], user_code: DEVICE_CODE },
        ]);
      },
    },
  ],
});
