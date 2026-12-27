import type { Page, Route } from '@playwright/test';
import { deferred, keyFixture, requestFixture, rights, signStart } from '../../src/test/bank-lock-fixtures';
import { expect, test } from '../fixture';
import {
  bankLockApi, button, keysPath, keysRegion, keysUrl, requestPath, requestRegion, requestsPath, requestUrl,
} from './bank-lock.helpers';
import { pushPage, turnOn, vapid } from './push-enrolment.helpers';
import appSettings from './responses/app-settings-default.json';

// Default scopes in the app's settings replace the provider's client, and the pages read their data again with the new
// one. So a page offers no action before its settings have settled: what the user started would be lost.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const settings = { ...appSettings, active: true, pkce_enabled: false, defaults: { scopes: ['openid', 'profile'] } };
/** The development demo runs each mount effect twice under React StrictMode. */
const twice = (json: object) => [{ json }, { json }];

/** Holds each settings answer until the returned function lets the next one go. */
const holdSettings = async (page: Page, answer: (route: Route) => Promise<void>) => {
  const gates = [deferred<void>(), deferred<void>()];
  let asked = 0;
  await page.route('**/app/settings', async (route) => {
    await gates[asked++]?.promise;
    await answer(route);
  });
  return { asked: () => asked, release: (index: number) => gates[index]?.resolve() };
};

const deskKeys = { [`GET ${keysPath}`]: twice({ keys: [keyFixture()] }) };

test('the bank-lock keys page waits for late settings, and then keeps an open question', async ({ page }) => {
  const api = await bankLockApi(page, deskKeys);
  const late = await holdSettings(page, (route) => route.fulfill({ json: settings }));
  await page.goto(keysUrl);
  const region = keysRegion(page);
  await expect.poll(late.asked).toBe(1);
  await expect(region.getByRole('status')).toHaveText('Loading…');
  await expect(region.getByRole('button')).toHaveCount(0);
  expect(api.routes()).toEqual([]);

  late.release(0);
  await button(region, 'Remove Desk key').click();
  await expect(region.getByRole('group', { name: 'Remove Desk key? It can no longer sign.' })).toBeVisible();
  expect(api.routes()).toHaveLength(2);
});

test('the bank-lock request page waits for late settings, and then keeps the sign step', async ({ page }) => {
  const read = `GET ${requestPath}`;
  const api = await bankLockApi(page, {
    [read]: twice(requestFixture({ viewer: rights({ can_sign: true }) })),
    [`GET ${requestsPath}`]: twice({ requests: [], next_cursor: null }),
    [`POST ${requestPath}/sign/start`]: [{ json: signStart() }],
  });
  const late = await holdSettings(page, (route) => route.fulfill({ json: settings }));
  await page.goto(requestUrl);
  const region = requestRegion(page);
  await expect.poll(late.asked).toBe(1);
  await expect(region.getByRole('status')).toHaveText('Loading…');
  await expect(region.getByRole('button')).toHaveCount(0);
  expect(api.routes()).not.toContain(read);

  late.release(0);
  await button(region, 'Sign with security key').click();
  await expect(button(region, 'Use security key')).toBeEnabled();
  expect(api.routes().filter((route) => route === read)).toHaveLength(2);
});

test('the sign-in approvals page offers nothing until its last client has read the settings', async ({ page }) => {
  await pushPage(page, { hosted: false });
  const late = await holdSettings(page, (route) =>
    route.fulfill({ json: { ...settings, push: { webpush_vapid_public_key: vapid } } }));
  await page.reload();
  const card = page.getByTestId('push-enrolment');
  await expect.poll(late.asked).toBe(1);
  await expect(card).toHaveAttribute('data-state', 'checking');

  // The client with the settings' scopes reads them once more.
  late.release(0);
  await expect.poll(late.asked).toBe(2);
  await expect(card).toHaveAttribute('data-state', 'checking');
  await expect(turnOn(page)).toHaveCount(0);

  late.release(1);
  await expect(turnOn(page)).toBeEnabled();
  expect(late.asked()).toBe(2);
});

test('a page whose settings cannot be read works without them', async ({ page }) => {
  await bankLockApi(page, deskKeys);
  const late = await holdSettings(page, (route) => route.fulfill({ status: 400, json: { error: { id: 'error.test', status: 400 } } }));
  await page.goto(keysUrl);
  await expect.poll(late.asked).toBe(1);
  late.release(0);
  await expect(button(keysRegion(page), 'Remove Desk key')).toBeEnabled();
});
