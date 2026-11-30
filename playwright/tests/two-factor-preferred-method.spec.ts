import type { Locator, Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { errorBody, jwt } from './email-verification.helpers';
import { appOrigin } from './enrollment-contract.helpers';
import { waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const pageUrl = `${appOrigin}/preferred-method`;
const methodsPath = '/v2/user/2fa/methods';
const preferredPath = '/v2/user/2fa/preferred-method';
const refusedCopy = 'This method cannot be used to sign in here. Choose another.';
const readFailedCopy = 'We could not load your sign-in methods. Try again.';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const list = (page: Page) => page.getByRole('list', { name: 'Preferred sign-in method' });
const row = (page: Page, name: string | RegExp) => list(page).getByRole('button', { name });
const noneRow = (page: Page) => row(page, /^No preference/);
const pressed = (locator: Locator, value: boolean) => expect(locator).toHaveAttribute('aria-pressed', String(value));

test.describe('preferred method stories', () => {
  const openStory = async (page: Page, name: string) => {
    await page.goto(`${storybookUrl}/iframe.html?id=components-twofactorpreferredmethod--${name}&viewMode=story`);
    await waitForStoryRendered(page);
    await expect(page.locator('#storybook-root')).not.toBeEmpty();
  };

  test('REQ-2 Loading announces the read', async ({ page }) => {
    await openStory(page, 'loading');
    await expect(page.getByRole('status')).toHaveText('Loading your sign-in methods...');
    await expect(page.getByRole('button')).toHaveCount(0);
  });

  test('REQ-2 NoPreference presses the no-preference row and lists every method', async ({ page }) => {
    await openStory(page, 'no-preference');
    await expect(list(page).getByRole('button')).toHaveText([/^No preference/, 'Authenticator app', 'Email code', 'Passkey']);
    await expect(noneRow(page)).toContainText('Sign-in picks the method.');
    await pressed(noneRow(page), true);
    for (const name of ['Authenticator app', 'Email code', 'Passkey']) await pressed(row(page, name), false);
  });

  test('REQ-2 Preferred presses only the preferred method', async ({ page }) => {
    await openStory(page, 'preferred');
    await pressed(row(page, 'Authenticator app'), true);
    await pressed(noneRow(page), false);
    await pressed(row(page, 'Email code'), false);
  });

  test('REQ-2 Busy disables every row', async ({ page }) => {
    await openStory(page, 'busy');
    const rows = list(page).getByRole('button');
    await expect(rows).toHaveCount(4);
    for (const button of await rows.all()) await expect(button).toBeDisabled();
    await pressed(row(page, 'Authenticator app'), true);
  });

  test('REQ-2 Saving keeps focus on the activated row and locks the others', async ({ page }) => {
    await openStory(page, 'saving');
    const tapped = row(page, 'Authenticator app');
    await expect(tapped).toHaveAttribute('aria-busy', 'true');
    await expect(tapped).toHaveAttribute('aria-disabled', 'true');
    await expect(tapped).toBeFocused();
    await expect(row(page, 'Email code')).toBeDisabled();
    await expect(row(page, 'Passkey')).toBeDisabled();
    await expect(noneRow(page)).toBeDisabled();
  });

  test('REQ-2 WriteError shows the refusal and keeps the pressed row', async ({ page }) => {
    await openStory(page, 'write-error');
    await expect(page.getByRole('alert')).toHaveText(refusedCopy);
    await pressed(row(page, 'Authenticator app'), true);
    await expect(row(page, 'Email code')).toBeEnabled();
  });

  test('REQ-2 Failed shows the message and a way to try again', async ({ page }) => {
    await openStory(page, 'failed');
    await expect(page.getByRole('alert')).toHaveText(readFailedCopy);
    await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeEnabled();
    await expect(list(page)).toHaveCount(0);
  });

  test('REQ-2 Empty says there is nothing to choose and offers no row', async ({ page }) => {
    await openStory(page, 'empty');
    await expect(page.getByRole('status')).toHaveText('You have no two-factor method to choose from yet.');
    await expect(page.getByRole('button')).toHaveCount(0);
  });

  test('REQ-2 DarkTheme shows rows with a second line and the preferred one pressed', async ({ page }) => {
    await openStory(page, 'dark-theme');
    await expect(list(page).getByRole('button')).toHaveCount(4);
    await pressed(row(page, 'Push notification On your phone'), true);
    await pressed(row(page, 'Push notification In this browser'), false);
    await expect(row(page, /^Authenticator app/)).toContainText('A code from your authenticator app');
  });
});

test.describe('preferred method on an app page', () => {
  const cors = {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-credentials': 'true',
    'access-control-expose-headers': 'retry-after',
    'access-control-allow-methods': 'GET, PUT, DELETE, OPTIONS',
  };
  type Reply = { status?: number; json: unknown };
  type Write = { method: string; body: unknown };
  type Api = {
    methods: string[];
    preferred: string | null;
    /** Answer for a PUT; default stores the method and answers it. */
    put?: Reply;
    /** Resolve to let a held PUT answer. */
    holdPut?: Promise<void>;
  };

  const signedIn = (page: Page) =>
    page.addInitScript(
      ([access, refresh, id]) => {
        window.localStorage.setItem('access', access);
        window.localStorage.setItem('refresh', refresh);
        window.localStorage.setItem('id_token', id);
      },
      [
        jwt({ type: 'access', aud: ['test_app_id'], email: 'user@example.com' }),
        jwt({ type: 'refresh' }),
        jwt({ type: 'id_token', email: 'user@example.com' }),
      ] as const,
    );

  const userApi = async (page: Page, api: Api) => {
    const writes: Write[] = [];
    let preferred = api.preferred;
    await page.route('**/v2/user/2fa/**', async (route: Route) => {
      const request = route.request();
      const headers = { ...cors, 'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' };
      const fulfill = (reply: Reply) => route.fulfill({ status: reply.status ?? 200, headers: { ...headers, 'retry-after': '0' }, json: reply.json });
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers });
        return;
      }
      const path = new URL(request.url()).pathname;
      if (path === methodsPath && request.method() === 'GET') {
        await fulfill({
          json: {
            registered_methods: api.methods.map((method, position) => ({
              method, preferred: method === preferred, recommended: position === 0,
            })),
          },
        });
        return;
      }
      if (path === preferredPath && request.method() === 'GET') {
        await fulfill({ json: { preferred_method: preferred } });
        return;
      }
      if (path === preferredPath && request.method() === 'PUT') {
        const body = request.postDataJSON() as { method?: string };
        writes.push({ method: 'PUT', body });
        if (api.holdPut) await api.holdPut;
        if (api.put) await fulfill(api.put);
        else {
          preferred = body.method ?? null;
          await fulfill({ json: { preferred_method: preferred } });
        }
        return;
      }
      if (path === preferredPath && request.method() === 'DELETE') {
        writes.push({ method: 'DELETE', body: request.postData() ? request.postDataJSON() : null });
        preferred = null;
        await fulfill({ json: { preferred_method: null } });
        return;
      }
      await fulfill({ status: 501, json: errorBody('error.not.implemented', 'Not mocked', 501, path) });
    });
    return { writes };
  };

  const open = async (page: Page, api: Api) => {
    await signedIn(page);
    const recorded = await userApi(page, api);
    await page.goto(pageUrl);
    return recorded;
  };

  test('REQ-2 lists what discovery answers, in its order, with no preference pressed', async ({ page }) => {
    await open(page, { methods: ['totp', 'email_otp', 'push_fcm', 'push_webpush'], preferred: null });

    await expect(list(page).getByRole('button')).toHaveText([
      /^No preference/, 'Authenticator app', 'Email code', 'Push notification (mobile app)', 'Push notification (browser)',
    ]);
    await pressed(noneRow(page), true);
    await pressed(row(page, 'Authenticator app'), false);
  });

  test('REQ-2 a stored preference comes back pressed', async ({ page }) => {
    await open(page, { methods: ['totp', 'email_otp'], preferred: 'email_otp' });

    await pressed(row(page, 'Email code'), true);
    await pressed(row(page, 'Authenticator app'), false);
    await pressed(noneRow(page), false);
  });

  test('REQ-2 several passkeys are one row', async ({ page }) => {
    await open(page, { methods: ['passkey', 'passkey', 'totp'], preferred: null });

    await expect(list(page).getByRole('button')).toHaveText([/^No preference/, 'Passkey', 'Authenticator app']);
  });

  test('REQ-2 tapping a method sends PUT with that method and presses its row', async ({ page }) => {
    const { writes } = await open(page, { methods: ['totp', 'email_otp'], preferred: null });

    await row(page, 'Email code').click();

    await pressed(row(page, 'Email code'), true);
    await pressed(noneRow(page), false);
    await pressed(row(page, 'Authenticator app'), false);
    await expect(row(page, 'Authenticator app')).toBeEnabled();
    expect(writes).toEqual([{ method: 'PUT', body: { method: 'email_otp' } }]);
  });

  test('REQ-2 tapping "No preference" sends DELETE and presses that row', async ({ page }) => {
    const { writes } = await open(page, { methods: ['totp', 'email_otp'], preferred: 'totp' });
    await pressed(row(page, 'Authenticator app'), true);

    await noneRow(page).click();

    await pressed(noneRow(page), true);
    await pressed(row(page, 'Authenticator app'), false);
    expect(writes).toEqual([{ method: 'DELETE', body: null }]);
  });

  test('REQ-2 tapping the row already pressed sends nothing', async ({ page }) => {
    const { writes } = await open(page, { methods: ['totp', 'email_otp'], preferred: null });
    await pressed(noneRow(page), true);

    await noneRow(page).click();
    await row(page, 'Authenticator app').click();
    await pressed(row(page, 'Authenticator app'), true);
    await row(page, 'Authenticator app').click();
    await noneRow(page).click();
    await pressed(noneRow(page), true);

    expect(writes.map((write) => write.method)).toEqual(['PUT', 'DELETE']);
  });

  test('REQ-2 a refused method shows the refusal, keeps the pressed row, and the next tap clears it', async ({ page }) => {
    const { writes } = await open(page, {
      methods: ['totp', 'email_otp'],
      preferred: 'totp',
      put: { status: 400, json: errorBody('error.2fa.preferred_method.unavailable', 'Private server diagnostic', 400, preferredPath) },
    });
    await pressed(row(page, 'Authenticator app'), true);

    await row(page, 'Email code').click();

    await expect(page.getByRole('alert')).toHaveText(refusedCopy);
    await expect(page.getByText('Private server diagnostic')).toHaveCount(0);
    await pressed(row(page, 'Authenticator app'), true);
    await pressed(row(page, 'Email code'), false);
    await expect(row(page, 'Email code')).toBeEnabled();
    expect(writes).toEqual([{ method: 'PUT', body: { method: 'email_otp' } }]);

    await noneRow(page).click();
    await pressed(noneRow(page), true);
    await expect(page.getByText(refusedCopy)).toHaveCount(0);
  });

  test('REQ-2 any other write failure asks to try again and keeps the pressed row', async ({ page }) => {
    await open(page, {
      methods: ['totp', 'email_otp'],
      preferred: 'totp',
      put: { status: 500, json: errorBody('error.server', 'Private server diagnostic', 500, preferredPath) },
    });

    await row(page, 'Email code').click();

    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('alert')).not.toHaveText(refusedCopy);
    await expect(page.getByText('Private server diagnostic')).toHaveCount(0);
    await pressed(row(page, 'Authenticator app'), true);
    await pressed(row(page, 'Email code'), false);
  });

  test('REQ-2 while a write is in flight the tapped row is busy and nothing can be activated', async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const { writes } = await open(page, { methods: ['totp', 'email_otp'], preferred: null, holdPut: held });
    try {
      const tapped = row(page, 'Email code');
      await tapped.click();

      await expect(tapped).toHaveAttribute('aria-busy', 'true');
      await expect(tapped).toHaveAttribute('aria-disabled', 'true');
      await expect(tapped).toBeFocused();
      await expect(row(page, 'Authenticator app')).toBeDisabled();
      await expect(noneRow(page)).toBeDisabled();

      await page.keyboard.press('Enter');
      await tapped.click({ force: true });
      release();
      await pressed(tapped, true);
      await expect(row(page, 'Authenticator app')).toBeEnabled();
      expect(writes).toEqual([{ method: 'PUT', body: { method: 'email_otp' } }]);
    } finally { release(); }
  });

  test('REQ-2 a failed read shows the failed state, and Try again shows the list once the read answers', async ({ page }) => {
    let fail = true;
    await signedIn(page);
    await userApi(page, { methods: ['totp', 'email_otp'], preferred: 'totp' });
    await page.route('**' + methodsPath, async (route) => {
      if (route.request().method() === 'OPTIONS' || !fail) {
        await route.fallback();
        return;
      }
      await route.fulfill({
        status: 500,
        headers: { ...cors, 'retry-after': '0' },
        json: errorBody('error.server', 'Private server diagnostic', 500, methodsPath),
      });
    });
    await page.goto(pageUrl);
    await expect(page.getByRole('alert')).toHaveText(readFailedCopy);
    await expect(list(page)).toHaveCount(0);

    fail = false;
    await page.getByRole('button', { name: 'Try again', exact: true }).click();

    await pressed(row(page, 'Authenticator app'), true);
    await expect(page.getByText(readFailedCopy)).toHaveCount(0);
  });

  test('REQ-2 a user with no presentable method sees the empty state', async ({ page }) => {
    await open(page, { methods: [], preferred: null });

    await expect(page.getByRole('status')).toHaveText('You have no two-factor method to choose from yet.');
    await expect(page.getByRole('button')).toHaveCount(0);
  });
});
