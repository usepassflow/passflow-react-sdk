import { expect } from '../../../fixture';
import { DEVICE_CODE, devicePage, devicePosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectedAssertion, passkeyPrompts, publicKeyOptions, stubPasskey } from '../../two-factor-passkey.helpers';

let sent: Awaited<ReturnType<typeof devicePage>>;
let prompts: unknown[] = [];

usecase({
  id: 'device-passkey',
  title: 'Approve a device with a passkey',
  surface: 'hosted',
  family: 'hosted',
  tags: ['@passkey'],
  description:
    "The user opens the device page and types the code from the terminal. The browser's passkey prompt opens at once, and the passkey signs the user in and approves the device with no other tap.",
  summary: 'After the code the passkey prompt opens at once, and the passkey signs the user in and approves the device.',
  docsSection: 'OAuth and OIDC',
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#sign-in-with-the-device-grant',
  config: {
    app: {
      type: 'cli',
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'passkey', strategy: {} },
      ],
      cli_settings: { allow_qr_passkey: true },
      // A third-party app gets the consent mode instead: its approval must show the scopes and the claims.
      oidc_settings: { first_party: true },
    },
    url: '<server>/oidc/device',
    account: 'has a passkey',
  },
  // The page's own requests have no runtime spec: their shapes are the hook's (src/hooks/use-device-verify.ts).
  mocksFrom: ['two-factor-passkey.helpers.ts'],
  mocks: async (page, config) => {
    await stubPasskey(page);
    sent = await devicePage(page, {
      mode: 'passkey',
      // The server sends no user_code in passkey mode.
      user_code: undefined,
      methods: { password: true, passkey: true },
    });
    prompts = await devicePosts(page, '/oidc/device/passkey/start', {
      passkey_challenge_id: 'passkey-row',
      publicKey: publicKeyOptions,
    });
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
        await page.getByLabel('Code', { exact: true }).fill(DEVICE_CODE);
        await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Continue and use the passkey',
      run: async (page) => {
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(page.getByRole('heading', { name: "You're signed in to Acme CLI" })).toBeVisible();
        await expect(page.getByText('You can close this page.')).toBeVisible();
        expect(sent.approvals).toEqual([
          { csrf: 'device-csrf', approval_ticket: 'approval-ticket', granted_scopes: ['openid'], user_code: DEVICE_CODE },
        ]);
        expect(await passkeyPrompts(page)).toBe(1);
        expect(prompts).toEqual([{ csrf: 'device-csrf', user_code: DEVICE_CODE }]);
        expect(sent.signIns).toHaveLength(1);
        expect(sent.signIns[0]).toMatchObject({
          csrf: 'device-csrf',
          method: 'passkey',
          passkey_challenge_id: 'passkey-row',
          passkey_data: expectedAssertion,
          user_code: DEVICE_CODE,
        });
      },
    },
  ],
});
