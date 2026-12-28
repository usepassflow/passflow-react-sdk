import { parseToken } from '@passflow/core';
import { deferred, keyFixture } from '../../../../src/test/bank-lock-fixtures';
import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { bankLockApi, button, keysPath, keysRegion, keysUrl } from '../../bank-lock.helpers';
import { stubKeyBrowser } from '../../security-keys.helpers';

const start = `POST ${keysPath}/add/start`;
const complete = `POST ${keysPath}/add/complete`;
/** What the stubbed security key answers. */
const createdKey = { id: 'AQ', rawId: 'AQ', type: 'public-key', response: { attestationObject: 'Aw', clientDataJSON: 'Ag' } };

/** Lets the server answer the add, so the walk can stop at the screen that asks for the key. */
let answerStart: () => void;
let api: Awaited<ReturnType<typeof bankLockApi>>;

usecase({
  id: 'bank-lock-keys',
  title: 'Add a bank-lock key',
  surface: 'sdk',
  family: 'account',
  tags: ['@security-key'],
  description:
    'An approver registers a hardware security key for signing held tenant changes. The key signs those changes only; it never signs the user in.',
  docs: 'https://docs.usepassflow.com/guides/tenants/bank-lock#step-2-each-approver-adds-a-bank-lock-key',
  config: {
    app: { origins: ['<app-origin>'] },
    server: { security: { bank_lock: { rp_id: '<domain>' } } },
    props: { PassflowProvider: { signInRequired: false }, BankLockKeysPage: {} },
    url: '<app>/bank-lock/keys',
    account:
      'signed in with a second factor (not an emailed code) in the last 10 minutes, and has no bank-lock key yet; the app is on an address under rp_id',
  },
  mocksFrom: ['bank-lock.helpers.ts', 'bank-lock-pages.spec.ts', 'security-keys.helpers.ts'],
  mocks: async (page, config) => {
    await stubKeyBrowser(page, 'signup');
    // The list is answered twice: StrictMode runs the mount effect twice.
    const none = { json: { keys: [] } };
    const started = deferred<void>();
    answerStart = started.resolve;
    const session = { acr: '2', auth_time: Math.floor(Date.now() / 1000) };
    const replies = {
      [`GET ${keysPath}`]: [none, none],
      [start]: [
        async () => {
          await started.promise;
          return {
            json: {
              public_key: {
                challenge: 'AQID',
                rp: { id: 'localhost', name: 'Passflow' },
                user: { id: 'AQ', name: 'user@example.test', displayName: 'user@example.test' },
                pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
                excludeCredentials: [],
                attestation: 'direct',
              },
            },
          };
        },
      ],
      [complete]: [{ status: 201, json: keyFixture() }],
    };
    api = await bankLockApi(page, replies, session);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the bank-lock keys page, already signed in',
      run: async (page) => {
        await page.goto(keysUrl);
        const region = keysRegion(page);
        await expect(page.getByRole('heading', { name: 'Bank-lock keys', level: 1 })).toBeVisible();
        await expect(region.getByRole('status')).toHaveText('No bank-lock keys yet.');
        await expect(button(region, 'Add a key')).toBeEnabled();
      },
    },
    {
      title: 'Choose "Add a key" and name it',
      run: async (page) => {
        const region = keysRegion(page);
        await button(region, 'Add a key').click();
        const name = region.getByRole('textbox', { name: 'Key name (optional)', exact: true });
        await name.fill('Desk key');
        await expect(name).toHaveValue('Desk key');
      },
    },
    {
      title: 'Continue, and get asked to touch the key',
      run: async (page) => {
        const region = keysRegion(page);
        const started = page.waitForRequest((request) => request.url().endsWith(`${keysPath}/add/start`));
        await button(region, 'Continue').click();
        // The server wants a second factor from the last 10 minutes (src/web/banklockhttp/keys.go).
        const token = (await started).headers().authorization?.replace('Bearer ', '') ?? '';
        const { acr, auth_time } = parseToken(token) as unknown as { acr: string; auth_time: number };
        expect(acr).toBe('2');
        expect(Date.now() / 1000 - auth_time).toBeLessThan(600);
        await expect(region.getByRole('status')).toHaveText('Touch your security key.');
      },
    },
    {
      title: 'Touch the key, and see that it was added',
      run: async (page) => {
        const region = keysRegion(page);
        answerStart();
        await expect(region.getByRole('status')).toHaveText('Desk key was added.');
        await expect(button(region, 'Done')).toBeVisible();
        const added = api.traffic.filter(({ route }) => route === start || route === complete);
        expect(added).toMatchObject([
          { route: start, body: { name: 'Desk key' } },
          { route: complete, body: { name: 'Desk key', response: createdKey } },
        ]);
      },
    },
    {
      title: 'Choose "Done", and see the key in the list',
      run: async (page) => {
        const region = keysRegion(page);
        await button(region, 'Done').click();
        await expect(region.getByRole('list', { name: 'Bank-lock keys' }).getByRole('listitem')).toContainText('Desk key');
      },
    },
    {
      title: 'Choose "Remove", and get asked first',
      run: async (page) => {
        const region = keysRegion(page);
        await button(region, 'Remove Desk key').click();
        await expect(region.getByRole('group', { name: 'Remove Desk key? It can no longer sign.' })).toBeVisible();
      },
    },
  ],
});
