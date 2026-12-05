import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { errorBody, jwt } from './email-verification.helpers';
import { appOrigin } from './enrollment-contract.helpers';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const pageUrl = `${appOrigin}/trusted-devices`;
const devicesPath = '/v2/user/2fa/trusted-devices';
const title = 'Trusted devices';
const tryAgainCopy = 'Something went wrong. Try again.';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const heading = (page: Page) => page.getByRole('heading', { level: 2, name: title });
const list = (page: Page) => page.getByRole('list', { name: 'Trusted devices' });
const rows = (page: Page) => list(page).getByRole('listitem');
const rowOf = (page: Page, name: string) => rows(page).filter({ hasText: name });
const revokeButton = (page: Page, name: string, platform: string) =>
  page.getByRole('button', { name: `Revoke ${name}, ${platform}` });
const revokeAllButton = (page: Page) => page.getByRole('button', { name: 'Revoke all', exact: true });

const stories = [
  'loading',
  'empty',
  'list',
  'busy',
  'error',
  'revoke-error',
  'confirm-one',
  'confirm-all',
  'push-approvals',
  'confirm-push',
  'push-turning-off',
] as const;
const confirmOneMessage = "Revoke Safari on iOS? You'll need two-factor the next time you sign in there.";
const confirmAllMessage = "Revoke all devices? You'll need two-factor the next time you sign in on each.";
const confirmPushMessage = 'Turn off sign-in approvals for Safari on iOS? You can turn them back on only in that browser.';
const turnOffPushButton = (page: Page, name: string, platform: string) =>
  page.getByRole('button', { name: `Turn off approvals ${name}, ${platform}` });

const openStory = async (page: Page, name: string, dark = false) => {
  const globals = dark ? 'a11y.manual:!true;theme:Dark' : 'a11y.manual:!true';
  await page.goto(`${storybookUrl}/iframe.html?id=components-trusteddevices--${name}&viewMode=story&globals=${globals}`);
  await waitForStoryRendered(page);
  await expect(heading(page)).toBeVisible();
};

test.describe('trusted devices stories', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const name of stories) {
      test(`REQ-ALL-1 ${name} renders its heading and passes the accessibility audit (${theme})`, async ({ page }) => {
        await openStory(page, name, theme === 'dark');
        const { violations } = await auditStory(page);
        expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
      });
    }
  }

  test('REQ-ALL-1 Loading announces the read and offers no action', async ({ page }) => {
    await openStory(page, 'loading');
    await expect(page.getByRole('status')).toHaveText('Loading…');
    await expect(page.getByRole('button')).toHaveCount(0);
  });

  test('REQ-ALL-1 Empty says there are no trusted devices yet', async ({ page }) => {
    await openStory(page, 'empty');
    await expect(page.getByRole('status')).toHaveText('No trusted devices yet.');
    await expect(page.getByRole('button')).toHaveCount(0);
  });

  test('REQ-TD-2 List shows each device with its badges and a named revoke button', async ({ page }) => {
    await openStory(page, 'list');
    await expect(rows(page)).toHaveCount(3);
    await expect(rowOf(page, 'Chrome')).toContainText('macOS');
    await expect(rowOf(page, 'Chrome')).toContainText('Last seen Dec 3, 2026');
    await expect(rowOf(page, 'Chrome').getByText('This device')).toBeVisible();
    await expect(rowOf(page, 'Chrome').getByText('Trusted', { exact: true })).toBeVisible();
    await expect(rowOf(page, 'Firefox').getByText('Not trusted')).toBeVisible();
    // The status labels read as one line of text joined with a middle dot, not as separate badges.
    await expect(rowOf(page, 'Chrome')).toContainText(/Trusted\s·\sThis device|This device\s·\sTrusted/);
    const current = await rowOf(page, 'Chrome').getByText('This device').boundingBox();
    const trusted = await rowOf(page, 'Chrome').getByText('Trusted', { exact: true }).boundingBox();
    expect(Math.abs((current?.y ?? 0) - (trusted?.y ?? -100))).toBeLessThan(2);
    for (const label of [
      rowOf(page, 'Chrome').getByText('Trusted', { exact: true }),
      rowOf(page, 'Firefox').getByText('Not trusted'),
    ]) {
      await expect(label).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(label).toHaveCSS('border-top-width', '0px');
      await expect(label).toHaveCSS('padding-left', '0px');
    }
    for (const [name, platform] of [
      ['Chrome', 'macOS'],
      ['Safari', 'iOS'],
      ['Firefox', 'Windows'],
    ] as const) {
      await expect(revokeButton(page, name, platform)).toBeEnabled();
    }
    await expect(revokeAllButton(page)).toBeEnabled();
    await expect(page.getByText(/score/i)).toHaveCount(0);
  });

  test('REQ-ALL-1 Busy spins the confirm button and disables every other action', async ({ page }) => {
    await openStory(page, 'busy');
    const group = page.getByRole('group', { name: /^Revoke Safari on iOS\?/ });
    await expect(group.getByRole('button', { name: 'Revoke', exact: true })).toHaveAttribute('aria-busy', 'true');
    await expect(group.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect(revokeButton(page, 'Chrome', 'macOS')).toBeDisabled();
    await expect(revokeButton(page, 'Firefox', 'Windows')).toBeDisabled();
    await expect(revokeAllButton(page)).toBeDisabled();
  });

  test('REQ-ALL-1 Error shows the read failure and a retry', async ({ page }) => {
    await openStory(page, 'error');
    await expect(page.getByRole('alert')).toHaveText("We couldn't load your devices.");
    await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await expect(list(page)).toHaveCount(0);
  });

  test('REQ-TD-4 RevokeError keeps the remaining devices and shows the reason', async ({ page }) => {
    await openStory(page, 'revoke-error');
    await expect(page.getByRole('alert')).toHaveText('Revoked 1 of 3 devices. The rest are still in the list.');
    await expect(rows(page)).toHaveCount(2);
    await expect(revokeAllButton(page)).toBeEnabled();
  });

  test('REQ-TD-3 ConfirmOne puts the confirmation under its row and locks revoke all', async ({ page }) => {
    await openStory(page, 'confirm-one');
    const group = page
      .getByTestId('trusted-device-d2')
      .getByRole('group', { name: confirmOneMessage });
    await expect(group.getByRole('button', { name: 'Revoke', exact: true })).toBeVisible();
    await expect(group.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(revokeAllButton(page)).toBeDisabled();
  });

  test('REQ-TD-4 ConfirmAll focuses its confirm button and locks every row', async ({ page }) => {
    await openStory(page, 'confirm-all');
    const group = page.getByRole('group', {
      name: confirmAllMessage,
    });
    await expect(group.getByRole('button', { name: 'Revoke all' })).toBeFocused();
    for (const [name, platform] of [
      ['Chrome', 'macOS'],
      ['Safari', 'iOS'],
      ['Firefox', 'Windows'],
    ] as const) {
      await expect(revokeButton(page, name, platform)).toBeDisabled();
    }
  });

  test('PushApprovals badges the devices with approvals on; only another device gets the action', async ({ page }) => {
    await openStory(page, 'push-approvals');
    await expect(rowOf(page, 'Chrome').getByText('Sign-in approvals', { exact: true })).toBeVisible();
    await expect(rowOf(page, 'Safari').getByText('Sign-in approvals', { exact: true })).toBeVisible();
    await expect(rowOf(page, 'Firefox').getByText('Sign-in approvals', { exact: true })).toHaveCount(0);
    await expect(turnOffPushButton(page, 'Chrome', 'macOS')).toHaveCount(0);
    await expect(turnOffPushButton(page, 'Safari', 'iOS')).toBeEnabled();
    await expect(turnOffPushButton(page, 'Firefox', 'Windows')).toHaveCount(0);
  });

  test('ConfirmPush puts the confirmation under its row and focuses its confirm button', async ({ page }) => {
    await openStory(page, 'confirm-push');
    const group = rowOf(page, 'Safari').getByRole('group', { name: confirmPushMessage });
    await expect(group.getByRole('button', { name: 'Turn off', exact: true })).toBeFocused();
    await expect(turnOffPushButton(page, 'Safari', 'iOS')).toBeDisabled();
    await expect(revokeAllButton(page)).toBeDisabled();
  });

  test('PushTurningOff spins the confirm button and disables every other action', async ({ page }) => {
    await openStory(page, 'push-turning-off');
    const group = page.getByRole('group', { name: confirmPushMessage });
    await expect(group.getByRole('button', { name: 'Turn off', exact: true })).toHaveAttribute('aria-busy', 'true');
    await expect(group.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect(turnOffPushButton(page, 'Safari', 'iOS')).toBeDisabled();
    for (const [name, platform] of [
      ['Chrome', 'macOS'],
      ['Safari', 'iOS'],
      ['Firefox', 'Windows'],
    ] as const) {
      await expect(revokeButton(page, name, platform)).toBeDisabled();
    }
    await expect(revokeAllButton(page)).toBeDisabled();
  });
});

test.describe('trusted devices on an app page', () => {
  const cors = {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-credentials': 'true',
    'access-control-expose-headers': 'retry-after',
    'access-control-allow-methods': 'GET, DELETE, OPTIONS',
  };
  type Reply = { status: number; json?: unknown };

  const chromeMac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const safariIos =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
  const firefoxWindows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';

  const serverDevices = () => [
    {
      id: 'd1',
      user_agent: chromeMac,
      trusted: true,
      created_at: '2026-09-01T09:00:00Z',
      last_used_at: '2026-12-03T10:00:00Z',
      expires_at: '2027-01-01T00:00:00Z',
      current: true,
    },
    {
      id: 'd2',
      user_agent: safariIos,
      trusted: true,
      created_at: '2026-11-28T08:00:00Z',
      current: false,
      push_approval: { registered_at: '2026-12-01T00:00:00Z' },
    },
    {
      id: 'd3',
      user_agent: firefoxWindows,
      trusted: false,
      created_at: '2026-08-01T09:00:00Z',
      last_used_at: '2026-10-02T12:00:00Z',
      current: false,
    },
  ];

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

  /**
   * Serves the device list; a DELETE answer per id overrides the default `{deleted: true}`. A DELETE of a device's
   * `/push` turns its approvals off with 204, or answers `pushReply`.
   */
  const devicesApi = async (page: Page, deleteReplies: Record<string, Reply> = {}, pushReply?: Reply) => {
    const deletes: string[] = [];
    const pushOffs: string[] = [];
    const devices = serverDevices();
    await page.route(`**${devicesPath}**`, async (route: Route) => {
      const request = route.request();
      const headers = { ...cors, 'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' };
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers });
        return;
      }
      const path = new URL(request.url()).pathname;
      if (path === devicesPath && request.method() === 'GET') {
        await route.fulfill({ status: 200, headers, json: { devices } });
        return;
      }
      if (path.startsWith(`${devicesPath}/`) && path.endsWith('/push') && request.method() === 'DELETE') {
        const id = decodeURIComponent(path.slice(devicesPath.length + 1, -'/push'.length));
        pushOffs.push(id);
        if (!pushReply) {
          const device = devices.find((d) => d.id === id);
          if (device) Reflect.deleteProperty(device, 'push_approval');
          await route.fulfill({ status: 204, headers });
          return;
        }
        await route.fulfill({ status: pushReply.status, headers, json: pushReply.json });
        return;
      }
      if (path.startsWith(`${devicesPath}/`) && request.method() === 'DELETE') {
        const id = decodeURIComponent(path.slice(devicesPath.length + 1));
        deletes.push(id);
        const reply = deleteReplies[id];
        if (!reply || reply.status === 404) {
          const at = devices.findIndex((device) => device.id === id);
          if (at >= 0) devices.splice(at, 1);
        }
        await route.fulfill({ status: reply?.status ?? 200, headers, json: reply?.json ?? { deleted: true } });
        return;
      }
      await route.fulfill({ status: 501, headers, json: errorBody('error.not.mocked', 'Not mocked', 501, path) });
    });
    return { deletes, pushOffs };
  };

  const open = async (page: Page, deleteReplies?: Record<string, Reply>, pushReply?: Reply) => {
    await signedIn(page);
    const recorded = await devicesApi(page, deleteReplies, pushReply);
    await page.goto(pageUrl);
    await expect(rows(page)).toHaveCount(3);
    return recorded;
  };

  test('REQ-TD-1 REQ-TD-2 lists what the server answers with name, platform, last seen and badges', async ({ page }) => {
    await open(page);

    await expect(heading(page)).toBeVisible();
    const chrome = rowOf(page, 'Chrome');
    await expect(chrome).toContainText('macOS');
    await expect(chrome).toContainText('Last seen Dec 3, 2026');
    await expect(chrome.getByText('Trusted', { exact: true })).toBeVisible();
    await expect(chrome.getByText('This device')).toBeVisible();

    const safari = rowOf(page, 'Safari');
    await expect(safari).toContainText('iOS');
    await expect(safari).toContainText('Last seen Nov 28, 2026');
    await expect(safari.getByText('Trusted', { exact: true })).toBeVisible();
    await expect(safari.getByText('This device')).toHaveCount(0);

    const firefox = rowOf(page, 'Firefox');
    await expect(firefox).toContainText('Windows');
    await expect(firefox).toContainText('Last seen Oct 2, 2026');
    await expect(firefox.getByText('Not trusted')).toBeVisible();
  });

  test('REQ-TD-3 revoke sends DELETE only after confirm and drops the row', async ({ page }) => {
    const { deletes } = await open(page);

    await revokeButton(page, 'Safari', 'iOS').click();
    const group = page.getByRole('group', {
      name: confirmOneMessage,
    });
    await expect(group).toBeVisible();
    expect(deletes).toEqual([]);

    await group.getByRole('button', { name: 'Revoke', exact: true }).click();

    await expect(rows(page)).toHaveCount(2);
    await expect(rowOf(page, 'Safari')).toHaveCount(0);
    expect(deletes).toEqual(['d2']);
  });

  test('REQ-TD-3 cancel sends nothing and keeps every device', async ({ page }) => {
    const { deletes } = await open(page);

    await revokeButton(page, 'Firefox', 'Windows').click();
    await page
      .getByRole('group', { name: /^Revoke Firefox on Windows\?/ })
      .getByRole('button', { name: 'Cancel' })
      .click();

    await expect(page.getByRole('group')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(3);
    expect(deletes).toEqual([]);
  });

  test('REQ-TD-3 a 404 answer says the device is no longer in the list', async ({ page }) => {
    const { deletes } = await open(page, {
      d3: {
        status: 404,
        json: errorBody('error.2fa.trusted_device.not_found', 'trusted device not found', 404, `${devicesPath}/d3`),
      },
    });

    await revokeButton(page, 'Firefox', 'Windows').click();
    await page
      .getByRole('group', { name: /^Revoke Firefox on Windows\?/ })
      .getByRole('button', { name: 'Revoke', exact: true })
      .click();

    await expect(page.getByRole('alert')).toHaveText('This device is no longer in the list.');
    await expect(page.getByText('trusted device not found')).toHaveCount(0);
    expect(deletes).toEqual(['d3']);
  });

  test('REQ-TD-3 a 500 answer asks to try again and keeps the device', async ({ page }) => {
    await open(page, {
      d2: { status: 500, json: errorBody('error.server', 'Private server diagnostic', 500, `${devicesPath}/d2`) },
    });

    await revokeButton(page, 'Safari', 'iOS').click();
    await page
      .getByRole('group', { name: /^Revoke Safari on iOS\?/ })
      .getByRole('button', { name: 'Revoke', exact: true })
      .click();

    await expect(page.getByRole('alert')).toHaveText(tryAgainCopy);
    await expect(page.getByText('Private server diagnostic')).toHaveCount(0);
    await expect(rowOf(page, 'Safari')).toHaveCount(1);
  });

  test('REQ-TD-4 revoke all sends one DELETE per device after confirm', async ({ page }) => {
    const { deletes } = await open(page);

    await revokeAllButton(page).click();
    const group = page.getByRole('group', {
      name: confirmAllMessage,
    });
    await expect(group).toBeVisible();
    expect(deletes).toEqual([]);

    await group.getByRole('button', { name: 'Revoke all' }).click();

    await expect(page.getByText('No trusted devices yet.')).toBeVisible();
    expect([...deletes].sort()).toEqual(['d1', 'd2', 'd3']);
    expect(deletes).toHaveLength(3);
  });

  test('REQ-TD-4 revoke all stops at the first failure and says how many were revoked', async ({ page }) => {
    const { deletes } = await open(page, {
      d2: { status: 500, json: errorBody('error.server', 'Private server diagnostic', 500, `${devicesPath}/d2`) },
    });

    await revokeAllButton(page).click();
    await page
      .getByRole('group', { name: /^Revoke all devices\?/ })
      .getByRole('button', { name: 'Revoke all' })
      .click();

    await expect(page.getByRole('alert')).toHaveText('Revoked 1 of 3 devices. The rest are still in the list.');
    await expect(rows(page)).toHaveCount(2);
    await expect(rowOf(page, 'Chrome')).toHaveCount(0);
    expect(deletes).toEqual(['d1', 'd2']);
  });

  test('turning sign-in approvals off sends DELETE of its push only after confirm and keeps the device', async ({ page }) => {
    const { deletes, pushOffs } = await open(page);
    await expect(rowOf(page, 'Safari').getByText('Sign-in approvals', { exact: true })).toBeVisible();
    await expect(rowOf(page, 'Chrome').getByText('Sign-in approvals', { exact: true })).toHaveCount(0);
    await expect(turnOffPushButton(page, 'Chrome', 'macOS')).toHaveCount(0);

    await turnOffPushButton(page, 'Safari', 'iOS').click();
    const group = page.getByRole('group', { name: confirmPushMessage });
    await expect(group).toBeVisible();
    expect(pushOffs).toEqual([]);
    await group.getByRole('button', { name: 'Turn off', exact: true }).click();

    await expect(turnOffPushButton(page, 'Safari', 'iOS')).toHaveCount(0);
    await expect(rowOf(page, 'Safari').getByText('Sign-in approvals', { exact: true })).toHaveCount(0);
    await expect(rows(page)).toHaveCount(3);
    expect(pushOffs).toEqual(['d2']);
    expect(deletes).toEqual([]);
  });

  test('a refused turn-off asks to try again and keeps approvals on', async ({ page }) => {
    const { pushOffs } = await open(
      page,
      {},
      {
        status: 500,
        json: errorBody('error.server', 'Private server diagnostic', 500, `${devicesPath}/d2/push`),
      },
    );

    await turnOffPushButton(page, 'Safari', 'iOS').click();
    await page.getByRole('group', { name: confirmPushMessage }).getByRole('button', { name: 'Turn off', exact: true }).click();

    await expect(page.getByRole('alert')).toHaveText(tryAgainCopy);
    await expect(page.getByText('Private server diagnostic')).toHaveCount(0);
    await expect(turnOffPushButton(page, 'Safari', 'iOS')).toBeEnabled();
    expect(pushOffs).toEqual(['d2']);
  });

  test('cancelling a turn-off sends nothing and keeps approvals on', async ({ page }) => {
    const { pushOffs } = await open(page);

    await turnOffPushButton(page, 'Safari', 'iOS').click();
    await page.getByRole('group', { name: confirmPushMessage }).getByRole('button', { name: 'Cancel' }).click();

    await expect(page.getByRole('group')).toHaveCount(0);
    await expect(rowOf(page, 'Safari').getByText('Sign-in approvals', { exact: true })).toBeVisible();
    expect(pushOffs).toEqual([]);
  });
});
