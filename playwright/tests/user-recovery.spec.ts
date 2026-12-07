import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { errorBody } from './email-verification.helpers';
import { appOrigin } from './enrollment-contract.helpers';
import { auditStory, waitForStoryRendered } from './storybook.helpers';
import { stubRegisteredMethods } from './upgrade-held-factors.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const pageUrl = `${appOrigin}/user-recovery`;
const serverOrigin = 'http://localhost:5432';
const routeBase = '/admin/users/user-1/2fa/recovery';
const title = 'Two-factor recovery';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const heading = (page: Page) => page.getByRole('heading', { level: 2, name: title });
const actionsList = (page: Page) => page.getByRole('list', { name: 'Recovery actions' });
const emailLink = (page: Page) => page.getByRole('button', { name: 'Email link', exact: true });
const createCode = (page: Page) => page.getByRole('button', { name: 'Create code', exact: true });
const copyStatus = (page: Page) => page.getByTestId('user-recovery-copy-status');

const stories = [
  'actions',
  'actions-busy',
  'confirm-reset-link',
  'confirm-clear',
  'confirm-bypass-code',
  'busy',
  'reset-link-sent',
  'reset-link-not-sent',
  'cleared',
  'bypass-code',
  'bypass-code-copied',
  'bypass-code-copy-failed',
  'step-up',
  'error',
  'error-no-retry',
] as const;

const resetLink = /Email a reset link/;
const recover = /Reset two-factor/;
const oneTimeCode = /Create a one-time code/;
const recoveryStarted = 'Recovery started for the user.';
const recoverQuestion = 'Reset two-factor for this user?';
const recoverWarning = 'This removes their authenticator app, recovery codes and trusted devices.';
const resetLinkQuestion = 'Email this user a reset link?';
const resetLinkWarning = 'This removes their trusted devices.';
const bypassCodeQuestion = 'Create a one-time code for this user?';
const bypassCodeWarning = 'The code signs them in once without two-factor.';
const resetLinkNotEmailed = "We couldn't email the reset link. Go back to try again or create a one-time code.";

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

  test('REQ-UR-4 Actions lists the three recovery actions under the identity reminder', async ({ page }) => {
    await openStory(page, 'actions');
    await expect(page.getByText("Confirm the user's identity first.", { exact: true })).toBeVisible();
    await expect(actionsList(page).getByRole('button')).toHaveCount(3);
    await expect(actionsList(page).getByRole('button', { name: resetLink })).toContainText(
      'Lets the user set up a new authenticator app. Works for 24 hours and removes their trusted devices.',
    );
    await expect(actionsList(page).getByRole('button', { name: recover })).toContainText(
      'Removes their authenticator app, recovery codes and trusted devices. They set up two-factor again at their next sign-in. Passkeys stay.',
    );
    await expect(actionsList(page).getByRole('button', { name: oneTimeCode })).toContainText(
      'Lets the user sign in once without two-factor, within 15 minutes.',
    );
  });

  test('REQ-UR-4 ActionsBusy locks every row and marks the chosen one busy', async ({ page }) => {
    await openStory(page, 'actions-busy');
    await expect(actionsList(page)).toHaveAttribute('aria-busy', 'true');
    for (const name of [resetLink, recover, oneTimeCode]) {
      await expect(actionsList(page).getByRole('button', { name })).toBeDisabled();
    }
    await expect(actionsList(page).getByRole('button', { name: resetLink })).toHaveAttribute('aria-busy', 'true');
    await expect(actionsList(page).getByRole('button', { name: recover })).not.toHaveAttribute('aria-busy');
  });

  test('REQ-UR-4 ConfirmClear asks to reset, warns what is removed, and its button is red', async ({ page }) => {
    await openStory(page, 'confirm-clear');
    await expect(page.getByText(recoverQuestion, { exact: true })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(recoverWarning);
    const confirm = page.getByRole('button', { name: 'Reset', exact: true });
    await expect(confirm).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeEnabled();

    // The confirm button carries the warning colour, not the primary colour.
    const colours = await confirm.evaluate((element) => {
      const resolve = (name: string) => {
        const probe = document.createElement('span');
        probe.style.backgroundColor = `var(${name})`;
        element.parentElement?.append(probe);
        const value = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return value;
      };
      return {
        button: getComputedStyle(element).backgroundColor,
        primary: resolve('--passflow-primary-color'),
        warning: resolve('--passflow-warning'),
      };
    });
    expect(colours.button).toBe(colours.warning);
    expect(colours.button).not.toBe(colours.primary);
  });

  test('REQ-UR-4 ConfirmResetLink and ConfirmBypassCode ask a question and say what the action does', async ({
    page,
  }) => {
    await openStory(page, 'confirm-reset-link');
    await expect(page.getByText(resetLinkQuestion, { exact: true })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(resetLinkWarning);
    await expect(emailLink(page)).toBeFocused();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeEnabled();

    await openStory(page, 'confirm-bypass-code');
    await expect(page.getByText(bypassCodeQuestion, { exact: true })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(bypassCodeWarning);
    await expect(createCode(page)).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  test('REQ-ALL-1 Busy spins the confirm button and disables cancel', async ({ page }) => {
    await openStory(page, 'busy');
    const confirm = page.getByRole('button', { name: 'Reset', exact: true });
    await expect(confirm).toHaveAttribute('aria-busy', 'true');
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  test('REQ-UR-2 ResetLinkSent reports a started recovery with the expiry, never a link, and offers Close', async ({
    page,
  }) => {
    await openStory(page, 'reset-link-sent');
    await expect(page.getByRole('status')).toHaveText(recoveryStarted);
    await expect(
      page.getByText('We emailed them a reset link. It works until Dec 5, 2026, 10:00 AM.', { exact: true }),
    ).toBeVisible();
    await expect(page.locator('#storybook-root a')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Done' })).toHaveCount(0);
  });

  test('REQ-UR-2 ResetLinkNotSent is a failure with Back alone', async ({ page }) => {
    await openStory(page, 'reset-link-not-sent');
    await expect(page.getByRole('alert')).toHaveText(resetLinkNotEmailed);
    await expect(page.locator('#storybook-root').getByRole('button')).toHaveText(['Back']);
  });

  test('REQ-UR-2 Cleared reports a started recovery and says the user sets up two-factor again', async ({ page }) => {
    await openStory(page, 'cleared');
    await expect(page.getByRole('status')).toHaveText(recoveryStarted);
    await expect(page.getByText("They'll set up two-factor again at their next sign-in.", { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeEnabled();
    await expect(page.locator('#storybook-root').getByText(/cleared/i)).toHaveCount(0);
  });

  test('REQ-UR-7 BypassCode shows the code once with a Copy link and Close', async ({ page }) => {
    await openStory(page, 'bypass-code');
    await expect(page.getByText('Give this code to the user.', { exact: true })).toBeVisible();
    await expect(page.getByRole('status', { name: 'One-time code' })).toHaveText('K7Q2-9XWD-4M8P');
    await expect(page.getByText("It works once, until 10:15 AM. You won't see it again.", { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeEnabled();
  });

  test('REQ-UR-7 a copied code is reported as status text under a Copy link that keeps its label and place', async ({
    page,
  }) => {
    const copy = page.getByRole('button', { name: 'Copy', exact: true });
    const close = page.getByRole('button', { name: 'Close', exact: true });
    await openStory(page, 'bypass-code');
    const before = { copy: await copy.boundingBox(), close: await close.boundingBox() };

    await openStory(page, 'bypass-code-copied');
    await expect(copyStatus(page)).toHaveText('Copied.');
    await expect(copyStatus(page)).toHaveRole('status');
    await expect(page.getByRole('button', { name: /Copied/ })).toHaveCount(0);
    expect({ copy: await copy.boundingBox(), close: await close.boundingBox() }).toEqual(before);

    // Status text, not a badge or a box: no fill and no border.
    const look = await copyStatus(page).evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, border: style.borderTopWidth };
    });
    expect(look).toEqual({ background: 'rgba(0, 0, 0, 0)', border: '0px' });
  });

  test('REQ-UR-7 a failed copy says to copy by hand and keeps the code on screen', async ({ page }) => {
    await openStory(page, 'bypass-code-copy-failed');
    await expect(copyStatus(page)).toHaveText("We couldn't copy the code. Select it and copy it.");
    await expect(page.getByRole('status', { name: 'One-time code' })).toHaveText('K7Q2-9XWD-4M8P');
    await expect(page.getByRole('button', { name: 'Copy', exact: true })).toBeEnabled();
  });

  test('REQ-UR-6 StepUp is a notice with a way back', async ({ page }) => {
    await openStory(page, 'step-up');
    await expect(page.getByRole('alert')).toHaveText("Confirm it's you first.");
    await expect(page.getByText('Sign in with two-factor, then try again.', { exact: true })).toBeVisible();
    await expect(page.locator('#storybook-root').getByRole('button')).toHaveText(['Back']);
  });

  test('REQ-UR-5 Error shows the generic reason with retry and back', async ({ page }) => {
    await openStory(page, 'error');
    await expect(page.getByRole('alert')).toHaveText('Something went wrong.');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Back' })).toBeEnabled();
  });

  test('REQ-UR-5 ErrorNoRetry shows the reason with Back alone', async ({ page }) => {
    await openStory(page, 'error-no-retry');
    await expect(page.getByRole('alert')).toHaveText('Too many tries. Try again in 5 minutes.');
    await expect(page.locator('#storybook-root').getByRole('button')).toHaveText(['Back']);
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

  /**
   * Answers the recovery routes; each reply list is used in order, the last one repeating. A POST waits for `hold`
   * when one is given, so a test can look at the screen while the request is in flight.
   */
  const recoveryApi = async (
    page: Page,
    replies: Partial<Record<'reset-link' | 'clear' | 'bypass-code', Reply[]>>,
    hold?: Promise<void>,
  ) => {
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
      await hold;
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

  const open = async (page: Page, replies: Parameters<typeof recoveryApi>[1], hold?: Promise<void>) => {
    const sent = await recoveryApi(page, replies, hold);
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

  test('REQ-UR-1 the reset link is sent only after confirm, with the app id and the admin token', async ({ page }) => {
    const sent = await open(page, { 'reset-link': [resetLinkReply(true)] });

    await choose(page, resetLink);
    await expect(page.getByText(resetLinkQuestion, { exact: true })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(resetLinkWarning);
    expect(sent).toEqual([]);

    await emailLink(page).click();

    await expect(page.getByRole('status')).toHaveText(recoveryStarted);
    await expect(
      page.getByText('We emailed them a reset link. It works until Dec 5, 2026, 10:00 AM.', { exact: true }),
    ).toBeVisible();
    expect(sent).toEqual([
      { method: 'POST', path: `${routeBase}/reset-link`, body: { app_id: 'app-1' }, authorization: 'Bearer admin-token' },
    ]);
    await expect(page.getByText(/LIVE-CREDENTIAL|tok-123/)).toHaveCount(0);
    expect(await page.content()).not.toContain('LIVE-CREDENTIAL');

    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(actionsList(page)).toBeVisible();
  });

  test('REQ-UR-4 while a confirmed action is in flight the confirm button is busy and Cancel is locked', async ({
    page,
  }) => {
    let release = () => {};
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sent = await open(page, { 'reset-link': [resetLinkReply(true)] }, hold);

    await choose(page, resetLink);
    await emailLink(page).click();

    await expect(emailLink(page)).toHaveAttribute('aria-busy', 'true');
    await expect(emailLink(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect(actionsList(page)).toHaveCount(0);

    release();
    await expect(page.getByRole('status')).toHaveText(recoveryStarted);
    expect(sent).toHaveLength(1);
  });

  test('REQ-UR-2 a reset link that was not emailed is a failure with Back alone', async ({ page }) => {
    const sent = await open(page, { 'reset-link': [resetLinkReply(false)] });

    await choose(page, resetLink);
    await emailLink(page).click();

    await expect(page.getByRole('alert')).toHaveText(resetLinkNotEmailed);
    await expect(page.getByText(recoveryStarted)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Close' })).toHaveCount(0);
    expect(await page.content()).not.toContain('LIVE-CREDENTIAL');

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(actionsList(page)).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  test('REQ-UR-1 recover is sent only after confirm, with no body', async ({ page }) => {
    const sent = await open(page, { clear: [{ status: 200, json: { email_sent: true } }] });

    await choose(page, recover);
    await expect(page.getByText(recoverQuestion, { exact: true })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(recoverWarning);
    await expect(page.getByRole('button', { name: 'Reset', exact: true })).toBeVisible();
    expect(sent).toEqual([]);

    await page.getByRole('button', { name: 'Reset', exact: true }).click();

    await expect(page.getByRole('status')).toHaveText(recoveryStarted);
    await expect(page.getByText("They'll set up two-factor again at their next sign-in.", { exact: true })).toBeVisible();
    expect(sent).toEqual([{ method: 'POST', path: `${routeBase}/clear`, body: null, authorization: 'Bearer admin-token' }]);

    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(actionsList(page)).toBeVisible();
  });

  test('REQ-UR-7 the one-time code is created only after confirm and gone after Close', async ({ page }) => {
    const sent = await open(page, {
      'bypass-code': [{ status: 201, json: { code: 'K7Q2-9XWD-4M8P', expires_at: '2026-12-04T10:15:00Z', email_sent: false } }],
    });

    await choose(page, oneTimeCode);
    await expect(page.getByText(bypassCodeQuestion, { exact: true })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(bypassCodeWarning);
    expect(sent).toEqual([]);

    await createCode(page).click();

    await expect(page.getByRole('status', { name: 'One-time code' })).toHaveText('K7Q2-9XWD-4M8P');
    await expect(page.getByText('Give this code to the user.', { exact: true })).toBeVisible();
    await expect(page.getByText("It works once, until 10:15 AM. You won't see it again.", { exact: true })).toBeVisible();
    expect(sent).toEqual([
      { method: 'POST', path: `${routeBase}/bypass-code`, body: null, authorization: 'Bearer admin-token' },
    ]);

    await page.getByRole('button', { name: 'Close', exact: true }).click();

    await expect(actionsList(page)).toBeVisible();
    await expect(page.getByText('K7Q2-9XWD-4M8P')).toHaveCount(0);
    expect(await page.content()).not.toContain('K7Q2-9XWD-4M8P');
  });

  test('REQ-UR-4 cancel on the recover confirmation sends nothing and returns to the actions', async ({ page }) => {
    const sent = await open(page, { clear: [{ status: 200, json: { email_sent: true } }] });

    await choose(page, recover);
    await page.getByRole('button', { name: 'Cancel' }).click();

    await expect(actionsList(page)).toBeVisible();
    await expect(actionsList(page).getByRole('button', { name: recover })).toBeEnabled();
    expect(sent).toEqual([]);
  });

  test('REQ-20 a 403 opens the step-up dialog first and cancelling shows the notice without replay', async ({ page }) => {
    // The challenge names no factors, so the dialog offers the ones the server lists for the user.
    await stubRegisteredMethods(page);
    const sent = await open(page, {
      clear: [{
        status: 403,
        json: errorBody('error.2fa.recovery.step_up_required', 'Step up', 403, `${routeBase}/clear`),
        headers: {
          'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2"',
          'access-control-expose-headers': 'WWW-Authenticate, retry-after',
        },
      }],
    });

    await choose(page, recover);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();

    const dialog = page.getByTestId('upgrade-dialog');
    const notice = page.getByText("Confirm it's you first.", { exact: true });
    await expect(dialog).toBeVisible();
    await expect(notice).toBeHidden();
    expect(sent).toHaveLength(1);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(notice).toBeVisible();
    await expect(page.getByText('Sign in with two-factor, then try again.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeEnabled();
    expect(sent).toHaveLength(1);
  });

  test('REQ-UR-5 a 429 with Retry-After says how long to wait and offers no retry', async ({ page }) => {
    await open(page, {
      'bypass-code': [
        {
          status: 429,
          headers: { 'retry-after': '300' },
          json: errorBody('error.2fa.recovery.rate_limited', 'Rate limited', 429, `${routeBase}/bypass-code`),
        },
      ],
    });

    await choose(page, oneTimeCode);
    await createCode(page).click();

    await expect(page.getByRole('alert')).toHaveText('Too many tries. Try again in 5 minutes.');
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Back' })).toBeEnabled();
  });

  test('REQ-UR-5 a 501 says recovery is off and offers no retry', async ({ page }) => {
    await open(page, {
      clear: [{ status: 501, json: errorBody('error.2fa.recovery.disabled', 'Off', 501, `${routeBase}/clear`) }],
    });

    await choose(page, recover);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();

    await expect(page.getByRole('alert')).toHaveText('Two-factor recovery is off on this server.');
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Back' })).toBeEnabled();
  });

  test('REQ-UR-5 a 404 says the user was not found and offers no retry', async ({ page }) => {
    await open(page, {
      clear: [{ status: 404, json: errorBody('error.user.not_found', 'User not found', 404, `${routeBase}/clear`) }],
    });

    await choose(page, recover);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();

    await expect(page.getByRole('alert')).toHaveText("We couldn't find this user.");
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Back' })).toBeEnabled();
  });

  test('REQ-UR-5 a 400 shows the server message and offers no retry', async ({ page }) => {
    const sent = await open(page, {
      'reset-link': [
        { status: 400, json: errorBody('error.app.inactive', 'The app is inactive.', 400, `${routeBase}/reset-link`) },
      ],
    });

    await choose(page, resetLink);
    await emailLink(page).click();

    await expect(page.getByRole('alert')).toHaveText('The app is inactive.');
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(actionsList(page)).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  test('REQ-UR-5 a 500 shows the generic failure, and Try again repeats the action', async ({ page }) => {
    const sent = await open(page, {
      clear: [
        { status: 500, body: '<html><body>Internal Server Error</body></html>' },
        { status: 200, json: { email_sent: true } },
      ],
    });

    await choose(page, recover);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();

    await expect(page.getByRole('alert')).toHaveText('Something went wrong.');
    await expect(page.getByText('Internal Server Error')).toHaveCount(0);

    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(page.getByRole('status')).toHaveText(recoveryStarted);
    expect(sent.map((request) => request.path)).toEqual([`${routeBase}/clear`, `${routeBase}/clear`]);
  });
});
