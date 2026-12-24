import type { Page, Request } from '@playwright/test';
import { expect, test as base } from '../fixture';
import { waitForRequestsSoFar } from './network.helpers';
import { appOrigin, fillCredentials, setupPasswordless } from './passwordless-approval.helpers';
import { type Answer, err, mockRoute } from './push-runtime.helpers';

export const pageApp = 'page-app';
export const accountApp = 'account-app';
export const root = appOrigin + '/cookie-login';
export const address = (path: string, query: Record<string, string> = {}) =>
  root + '/' + path + '?' + new URLSearchParams({ appid: pageApp, ...query });

export const reopen = 'Your sign-in changed or could not be checked. Reopen this page.';
const methodKeyOf = (app: string) => 'passflow_last_sign_in_method_' + app;
export const methodKey = methodKeyOf(pageApp);

type Write = { area: string; key: string; method?: string };

// REQ-storage: record writes outside the document, including keys removed before navigation.
export const test = base.extend<{ writes: Write[]; storageApp: string }>({
  storageApp: [pageApp, { option: true }],
  writes: [
    async ({ page, storageApp }, use) => {
      const methodKey = methodKeyOf(storageApp);
      const writes: Write[] = [];
      await page.exposeFunction('recordStorageWrite', (write: Write) => {
        writes.push(write);
      });
      await page.addInitScript(
        ({ root, methodKey }) => {
          if (!location.href.startsWith(root + '/')) return;
          const record = (window as Window & { recordStorageWrite?: (write: Write) => void }).recordStorageWrite;
          const set = Storage.prototype.setItem;
          Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
            record?.({
              area: this === localStorage ? 'local' : 'tab',
              key,
              method: key === methodKey ? value : undefined,
            });
            set.call(this, key, value);
          };
        },
        { root, methodKey },
      );
      await use(writes);
      const allowed = new Set([
        'local:passflowDeviceId',
        'local:' + methodKey,
        'tab:passflow_federated_pkce',
        // Where an invitation's sign-in ends, while a redirect start is away. Never the token.
        'tab:passflow_invitation_return',
        'tab:passflow_pwless_pending',
        'tab:passflow_2fa_pkce',
      ]);
      expect(writes.filter(({ area, key }) => !allowed.has(area + ':' + key))).toEqual([]);
      for (const write of writes) {
        if (write.key === methodKey) expect(['google', 'other']).toContain(write.method);
      }
    },
    { auto: true },
  ],
});

export const signedOut = err(401, 'error.api.hosted_session.required');
export const signedIn = (sub = 'person-one', acr = '1'): Answer => ({
  json: {
    sub,
    acr,
    amr: ['pwd'],
    methods: ['password'],
    auth_time: Math.floor(Date.now() / 1000),
    expires_at: 4102444800,
    app_id: accountApp,
  },
});

export const infoPath = '/auth/session/info';
export const upgradePath = '/auth/session/upgrade';

export async function account(page: Page, initial = signedIn()) {
  await setupPasswordless(page, { pkce: false });
  const state = { answer: initial };
  const reads = await mockRoute(page, infoPath, 'POST', () => state.answer);
  const documents: Request[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'document' && new URL(request.url()).pathname === '/cookie-login/signin') {
      documents.push(request);
    }
  });
  return { state, reads, documents };
}

export async function submitPassword(page: Page) {
  await fillCredentials(page);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
}

export async function expectForcedForm(page: Page, documents: Request[], from: string) {
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await waitForRequestsSoFar(page);
  expect(documents).toHaveLength(1);
  const url = new URL(page.url());
  expect(url.origin + url.pathname).toBe(root + '/signin');
  expect(url.searchParams.get('prompt')).toBe('login');
  expect(url.searchParams.get('redirectto')).toBe(from);
}

export function expectHeaders(request: Request, app: string) {
  const headers = request.headers();
  expect(headers['x-passflow-clientid']).toBe(app);
  expect(headers['x-passflow-csrf']).toBe('1');
  expect(headers['x-passflow-deviceid']).toBeTruthy();
  expect(headers.authorization).toBeUndefined();
}

export const changes = [
  { name: 'the account changes', answer: signedIn('person-two') },
  { name: 'the check fails', answer: err(500, 'error.server') },
  { name: 'the user signs out', answer: signedOut },
];

// REQ-person: watch the original document too, so an error flashed before a redirect cannot pass.
export async function guardAction(page: Page, api: Awaited<ReturnType<typeof account>>, answer: Answer) {
  const from = page.url();
  const before = api.reads.length;
  const ended = answer.status === 401;
  let flashed = false;
  if (ended) {
    await page.exposeFunction('reopenShown', () => {
      flashed = true;
    });
    await page.evaluate((message) => {
      new MutationObserver(() => {
        if (document.body?.innerText.includes(message)) {
          (window as Window & { reopenShown?: () => void }).reopenShown?.();
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    }, reopen);
  }
  return async () => {
    if (ended) {
      await expectForcedForm(page, api.documents, from);
      expect(flashed).toBe(false);
      await expect(page.getByText(reopen)).toHaveCount(0);
    } else {
      await expect(page.getByText(reopen, { exact: true })).toBeVisible();
      await expect(page).toHaveURL(from);
      expect(api.documents).toHaveLength(0);
    }
    await waitForRequestsSoFar(page);
    expect(api.reads.length).toBeGreaterThan(before);
  };
}
