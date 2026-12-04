import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { errorBody } from './email-verification.helpers';
import { appOrigin } from './enrollment-contract.helpers';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const pageUrl = `${appOrigin}/user-recovery`;
const serverOrigin = 'http://localhost:5432';
const routeBase = '/admin/users/user-1/2fa/recovery';
const title = 'Two-factor recovery';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const heading = (page: Page) => page.getByRole('heading', { level: 2, name: title });
const actionsList = (page: Page) => page.getByRole('list', { name: 'Recovery actions' });

const stories = [
  'actions',
  'confirm-reset-link',
  'confirm-clear',
  'confirm-bypass-code',
  'busy',
  'reset-link-sent',
  'cleared',
  'bypass-code',
  'bypass-code-copied',
  'bypass-code-copy-failed',
  'step-up',
  'error',
] as const;

const openStory = async (page: Page, name: string, dark = false) => {
  const globals = dark ? 'a11y.manual:!true;theme:Dark' : 'a11y.manual:!true';
  await page.goto(`${storybookUrl}/iframe.html?id=components-userrecovery--${name}&viewMode=story&globals=${globals}`);
  await waitForStoryRendered(page);
  await expect(heading(page)).toBeVisible();
};

test.describe('user recovery stories', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const name of stories) {
      test(`REQ-ALL-1 ${name} renders its heading and passes the accessibility audit (${theme})`, async ({ page }) => {
        await openStory(page, name, theme === 'dark');
        const { violations } = await auditStory(page);
        expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
      });
    }
  }

  test('REQ-UR-4 Actions lists the three recovery actions', async ({ page }) => {
    await openStory(page, 'actions');
    await expect(actionsList(page).getByRole('button')).toHaveCount(3);
    await expect(actionsList(page).getByRole('button', { name: /Send a reset link/ })).toBeVisible();
    await expect(actionsList(page).getByRole('button', { name: /Clear and re-enrol/ })).toBeVisible();
    await expect(actionsList(page).getByRole('button', { name: /Issue a one-time code/ })).toBeVisible();
  });

  test('REQ-UR-4 ConfirmResetLink asks before sending and focuses the confirm button', async ({ page }) => {
    await openStory(page, 'confirm-reset-link');
    await expect(page.getByRole('status')).toContainText('Send the user a link to replace their authenticator app?');
    await expect(page.getByRole('button', { name: 'Send link' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  test('REQ-UR-4 ConfirmClear and ConfirmBypassCode offer confirm and cancel', async ({ page }) => {
    await openStory(page, 'confirm-clear');
    await expect(page.getByRole('status')).toContainText("Remove this user's authenticator app and recovery codes?");
    await expect(page.getByRole('button', { name: 'Clear', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeEnabled();

    await openStory(page, 'confirm-bypass-code');
    await expect(page.getByRole('status')).toContainText('Issue a one-time bypass code?');
    await expect(page.getByRole('button', { name: 'Issue code' })).toBeEnabled();
  });

  test('REQ-ALL-1 Busy spins the confirm button and disables cancel', async ({ page }) => {
    await openStory(page, 'busy');
    const clear = page.getByRole('button', { name: 'Clear', exact: true });
    await expect(clear).toHaveAttribute('aria-busy', 'true');
    await expect(clear).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  test('REQ-UR-2 ResetLinkSent shows the expiry and never a link', async ({ page }) => {
    await openStory(page, 'reset-link-sent');
    await expect(page.getByText('Reset link sent. It works until Dec 5, 2026, 10:00 AM.')).toBeVisible();
    await expect(page.getByText('The user was emailed.')).toBeVisible();
    await expect(page.locator('#storybook-root a')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Done' })).toBeEnabled();
  });

  test('REQ-UR-2 Cleared says the user enrols again', async ({ page }) => {
    await openStory(page, 'cleared');
    await expect(page.getByRole('status')).toHaveText('Second factors cleared. The user enrols again at their next sign-in.');
  });

  test('REQ-UR-7 BypassCode shows the code once with copy and done', async ({ page }) => {
    await openStory(page, 'bypass-code');
    await expect(page.getByRole('status', { name: 'Bypass code' })).toHaveText('K7Q2-9XWD-4M8P');
    await expect(page.getByText('Shown once. It works once, until 10:15 AM.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Copy|Copied)$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Done' })).toBeEnabled();
  });

  test('REQ-UR-6 StepUp is a notice with a way back', async ({ page }) => {
    await openStory(page, 'step-up');
    await expect(page.getByRole('alert')).toContainText('Verify it is you first.');
    await expect(page.getByRole('button', { name: 'Back' })).toBeEnabled();
  });

  test('REQ-UR-5 Error shows the reason with retry and back', async ({ page }) => {
    await openStory(page, 'error');
    await expect(page.getByRole('alert')).toHaveText('Too many recovery actions. Try again in 5 minutes.');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Back' })).toBeEnabled();
  });
});

test.describe('user recovery on the demo page', () => {
  type Reply = { status: number; json?: unknown; body?: string; headers?: Record<string, string> };
  type Sent = { method: string; path: string; body: unknown; authorization: string | undefined };

  const corsFor = (route: Route) => ({
    'access-control-allow-origin': appOrigin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*',
    'access-control-expose-headers': 'retry-after',
  });

  /** Answers the recovery routes; each reply list is used in order, the last one repeating. */
  const recoveryApi = async (page: Page, replies: Partial<Record<'reset-link' | 'clear' | 'bypass-code', Reply[]>>) => {
    const sent: Sent[] = [];
    await page.route(`${serverOrigin}/admin/**`, async (route) => {
      const request = route.request();
      const headers = corsFor(route);
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers });
        return;
      }
      const path = new URL(request.url()).pathname;
      const raw = request.postData();
      sent.push({
        method: request.method(),
        path,
        body: raw ? JSON.parse(raw) : null,
        authorization: request.headers().authorization,
      });
      const key = path.split('/').pop() as 'reset-link' | 'clear' | 'bypass-code';
      const list = replies[key];
      const reply = list && list.length > 1 ? list.shift() : list?.[0];
      if (!reply) {
        await route.fulfill({ status: 501, headers, json: errorBody('error.not.mocked', 'Not mocked', 501, path) });
        return;
      }
      await route.fulfill({
        status: reply.status,
        headers: { ...headers, ...reply.headers },
        ...(reply.json !== undefined ? { json: reply.json } : { body: reply.body ?? '', contentType: 'text/html' }),
      });
    });
    return sent;
  };

  const open = async (page: Page, replies: Parameters<typeof recoveryApi>[1]) => {
    const sent = await recoveryApi(page, replies);
    await page.goto(pageUrl);
    await expect(heading(page)).toBeVisible();
    await expect(actionsList(page)).toBeVisible();
    return sent;
  };

  const choose = (page: Page, action: RegExp) => actionsList(page).getByRole('button', { name: action }).click();

  const resetLinkReply = (email_sent: boolean): Reply => ({
    status: 200,
    json: {
      link: 'https://auth.example.com/2fa/recovery?token=LIVE-CREDENTIAL',
      token_id: 'tok-123',
      expires_at: '2026-12-05T10:00:00Z',
      email_sent,
    },
  });

  test('REQ-UR-1 reset link is sent only after confirm, with the app id and the admin token', async ({ page }) => {
    const sent = await open(page, { 'reset-link': [resetLinkReply(true)] });

    await choose(page, /Send a reset link/);
    await expect(page.getByRole('button', { name: 'Send link' })).toBeVisible();
    expect(sent).toEqual([]);

    await page.getByRole('button', { name: 'Send link' }).click();

    await expect(page.getByText(/^Reset link sent\./)).toBeVisible();
    expect(sent).toEqual([
      { method: 'POST', path: `${routeBase}/reset-link`, body: { app_id: 'app-1' }, authorization: 'Bearer admin-token' },
    ]);
    await expect(page.getByText(/LIVE-CREDENTIAL|tok-123/)).toHaveCount(0);
    expect(await page.content()).not.toContain('LIVE-CREDENTIAL');
  });

  test('REQ-UR-2 a reset link whose email was not sent says the user has no link', async ({ page }) => {
    await open(page, { 'reset-link': [resetLinkReply(false)] });

    await choose(page, /Send a reset link/);
    await page.getByRole('button', { name: 'Send link' }).click();

    await expect(page.getByText(/^Reset link sent\./)).toBeVisible();
    await expect(
      page.getByText('The email could not be sent, so the user has no link. Try again, or issue a one-time code.'),
    ).toBeVisible();
  });

  test('REQ-UR-1 clear is sent only after confirm, with no body', async ({ page }) => {
    const sent = await open(page, { clear: [{ status: 200, json: { email_sent: true } }] });

    await choose(page, /Clear and re-enrol/);
    await expect(page.getByRole('button', { name: 'Clear', exact: true })).toBeVisible();
    expect(sent).toEqual([]);

    await page.getByRole('button', { name: 'Clear', exact: true }).click();

    await expect(page.getByText('Second factors cleared. The user enrols again at their next sign-in.')).toBeVisible();
    expect(sent).toEqual([{ method: 'POST', path: `${routeBase}/clear`, body: null, authorization: 'Bearer admin-token' }]);

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(actionsList(page)).toBeVisible();
  });

  test('REQ-UR-7 the bypass code is shown after confirm and gone after Done', async ({ page }) => {
    const sent = await open(page, {
      'bypass-code': [{ status: 201, json: { code: 'K7Q2-9XWD-4M8P', expires_at: '2026-12-04T10:15:00Z', email_sent: false } }],
    });

    await choose(page, /Issue a one-time code/);
    await expect(page.getByRole('button', { name: 'Issue code' })).toBeVisible();
    expect(sent).toEqual([]);

    await page.getByRole('button', { name: 'Issue code' }).click();

    await expect(page.getByRole('status', { name: 'Bypass code' })).toHaveText('K7Q2-9XWD-4M8P');
    await expect(page.getByText('Give this code to the user.')).toBeVisible();
    await expect(page.getByText(/^Shown once\./)).toBeVisible();
    expect(sent).toEqual([
      { method: 'POST', path: `${routeBase}/bypass-code`, body: null, authorization: 'Bearer admin-token' },
    ]);

    await page.getByRole('button', { name: 'Done' }).click();

    await expect(actionsList(page)).toBeVisible();
    await expect(page.getByText('K7Q2-9XWD-4M8P')).toHaveCount(0);
    expect(await page.content()).not.toContain('K7Q2-9XWD-4M8P');
  });

  test('REQ-UR-4 cancel sends nothing and returns to the actions', async ({ page }) => {
    const sent = await open(page, { clear: [{ status: 200, json: { email_sent: true } }] });

    await choose(page, /Clear and re-enrol/);
    await page.getByRole('button', { name: 'Cancel' }).click();

    await expect(actionsList(page)).toBeVisible();
    expect(sent).toEqual([]);
  });

  test('REQ-UR-6 a 403 step-up refusal shows the step-up notice, not an error', async ({ page }) => {
    const sent = await open(page, {
      clear: [{ status: 403, json: errorBody('error.2fa.recovery.step_up_required', 'Step up', 403, `${routeBase}/clear`) }],
    });

    await choose(page, /Clear and re-enrol/);
    await page.getByRole('button', { name: 'Clear', exact: true }).click();

    await expect(page.getByText('Verify it is you first.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  test('REQ-UR-5 a 429 with Retry-After says how long to wait', async ({ page }) => {
    await open(page, {
      'bypass-code': [
        {
          status: 429,
          headers: { 'retry-after': '300' },
          json: errorBody('error.2fa.recovery.rate_limited', 'Rate limited', 429, `${routeBase}/bypass-code`),
        },
      ],
    });

    await choose(page, /Issue a one-time code/);
    await page.getByRole('button', { name: 'Issue code' }).click();

    await expect(page.getByRole('alert')).toHaveText('Too many recovery actions. Try again in 5 minutes.');
  });

  test('REQ-UR-5 a 501 says recovery is turned off', async ({ page }) => {
    await open(page, {
      clear: [{ status: 501, json: errorBody('error.2fa.recovery.disabled', 'Off', 501, `${routeBase}/clear`) }],
    });

    await choose(page, /Clear and re-enrol/);
    await page.getByRole('button', { name: 'Clear', exact: true }).click();

    await expect(page.getByRole('alert')).toHaveText('Two-factor recovery is turned off on this server.');
  });

  test('REQ-UR-5 a 404 says the user no longer exists', async ({ page }) => {
    await open(page, {
      clear: [{ status: 404, json: errorBody('error.user.not_found', 'User not found', 404, `${routeBase}/clear`) }],
    });

    await choose(page, /Clear and re-enrol/);
    await page.getByRole('button', { name: 'Clear', exact: true }).click();

    await expect(page.getByRole('alert')).toHaveText('This user no longer exists.');
  });

  test('REQ-UR-5 a 400 shows the server message', async ({ page }) => {
    await open(page, {
      'reset-link': [
        { status: 400, json: errorBody('error.app.inactive', 'The app is inactive.', 400, `${routeBase}/reset-link`) },
      ],
    });

    await choose(page, /Send a reset link/);
    await page.getByRole('button', { name: 'Send link' }).click();

    await expect(page.getByRole('alert')).toHaveText('The app is inactive.');
  });

  test('REQ-UR-5 a 500 asks to try again, and Try again repeats the action', async ({ page }) => {
    const sent = await open(page, {
      clear: [
        { status: 500, body: '<html><body>Internal Server Error</body></html>' },
        { status: 200, json: { email_sent: true } },
      ],
    });

    await choose(page, /Clear and re-enrol/);
    await page.getByRole('button', { name: 'Clear', exact: true }).click();

    await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
    await expect(page.getByText('Internal Server Error')).toHaveCount(0);

    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(page.getByText('Second factors cleared. The user enrols again at their next sign-in.')).toBeVisible();
    expect(sent.map((request) => request.path)).toEqual([`${routeBase}/clear`, `${routeBase}/clear`]);
  });
});
