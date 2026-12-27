import { requestFixture, requestHash, rights, signHash, signStart } from '../../../../src/test/bank-lock-fixtures';
import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { bankLockApi, button, requestPath, requestRegion, requestsPath, requestUrl } from '../../bank-lock.helpers';
import { stubKeyBrowser } from '../../security-keys.helpers';
import { expectedAssertion } from '../../two-factor-passkey.helpers';

const held = requestFixture({ viewer: rights({ can_sign: true, can_cancel: true }) });
const signedOnce = requestFixture({
  state: 'signing',
  signatures: [
    {
      user_id: 'approver',
      email: 'user@example.test',
      credential_id: 'AQ',
      aaguid: '00000000-0000-0000-0000-000000000000',
      signed_at: '2026-12-06T10:05:00Z',
    },
  ],
  viewer: rights({ signed: true, can_cancel: true }),
});
const start = `POST ${requestPath}/sign/start`;
const complete = `POST ${requestPath}/sign/complete`;

let api: Awaited<ReturnType<typeof bankLockApi>>;

usecase({
  id: 'bank-lock-approve',
  title: 'Approve a held change (bank lock)',
  surface: 'sdk',
  family: 'account',
  tags: ['@security-key'],
  description:
    'A tenant holds its most sensitive changes until two approvers sign them. The approver reads the change and its hash, then signs it with a hardware security key.',
  docs: 'https://docs.usepassflow.com/guides/tenants/bank-lock#step-4-approve-a-held-change',
  config: {
    app: { origins: ['<app-origin>'] },
    server: { security: { bank_lock: { rp_id: '<domain>' } } },
    resources: {
      bank_lock: {
        actions: { 'tenant.delete': { wait_seconds: 3600, expiry_seconds: 86400 } },
        veto_user_ids: [],
        veto_threshold: 1,
      },
    },
    props: {
      PassflowProvider: { signInRequired: false },
      BankLockRequestPage: { tenantId: '<tenant-id>', requestId: '<request-id>', keysHref: '<keys page>' },
    },
    url: '<app>/bank-lock?tenant_id=<tenant-id>&request_id=<request-id>',
    account:
      "is signed in, is an owner or admin in the tenant's root group, and has a bank-lock key; the app is on an address under rp_id",
  },
  mocksFrom: ['bank-lock.helpers.ts', 'bank-lock-pages.spec.ts', 'security-keys.helpers.ts'],
  mocks: async (page, config) => {
    await stubKeyBrowser(page, 'signin');
    // Every read is answered twice: StrictMode runs each mount effect twice.
    const list = { json: { requests: [held], next_cursor: null } };
    api = await bankLockApi(page, {
      [`GET ${requestPath}`]: [{ json: held }, { json: held }],
      [`GET ${requestsPath}`]: [list, list],
      [start]: [{ json: signStart() }],
      [complete]: [{ json: signedOnce }],
    });
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the held change, already signed in',
      run: async (page) => {
        await page.goto(requestUrl);
        const region = requestRegion(page);
        await expect(page.getByRole('heading', { name: 'Delete the tenant', level: 1 })).toBeVisible();
        await expect(region.getByText('Waiting for signatures', { exact: true })).toBeVisible();
        await expect(region.getByTestId('bank-lock-hash')).toHaveText(requestHash);
        await expect(button(region, 'Sign with security key')).toBeEnabled();
        await expect(button(region, 'Reject')).toBeEnabled();
      },
    },
    {
      title: 'Choose to sign and check the hash',
      run: async (page) => {
        const region = requestRegion(page);
        await button(region, 'Sign with security key').click();
        await expect(button(region, 'Use security key')).toBeEnabled();
        // The hash the server sent to sign now replaces the one the page was opened with. A real server sends the same
        // hash twice; the two fixtures differ to show which one the page reads.
        await expect(region.getByTestId('bank-lock-hash')).toHaveText(signHash);
        expect(api.routes()).not.toContain(complete);
      },
    },
    {
      title: 'Sign with the security key',
      run: async (page) => {
        const region = requestRegion(page);
        await button(region, 'Use security key').click();
        await expect(region.getByRole('status')).toHaveText('Signed.');
        await expect(region.getByText('Waiting for the second signature', { exact: true })).toBeVisible();
        await expect(region.getByText('user@example.test', { exact: true })).toBeVisible();
        await expect(button(region, 'Sign with security key')).toHaveCount(0);
        const signatures = api.traffic.filter(({ route }) => route === complete);
        expect(signatures).toMatchObject([{ body: { response: expectedAssertion } }]);
      },
    },
  ],
});
