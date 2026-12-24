import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { button, dialog } from './bank-lock.helpers';
import { watchFor } from './hosted-page.helpers';
import { expectForcedForm, guardAction, signedIn, signedOut, test } from './hosted-page-account.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import {
  devices,
  endpoint,
  hostedPush,
  on,
  otherPerson,
  owner,
  pushPage,
  subscribedKey,
  subscribeElsewhere,
  turnOff,
  turnOn,
  upgrade,
  vapid,
  warning,
} from './push-enrolment.helpers';
import { type Answer, err } from './push-runtime.helpers';

const notice = (page: Page) => page.getByText(warning, { exact: true });
const empty = { json: { devices: [] } };
type Case = [string, Answer, boolean, ('matching' | 'unknown' | 'foreign')?];
const common: Case[] = [
  ['the current device has approvals', owner, true],
  ['current and push approval are on different devices', otherPerson, false],
  ['empty list', empty, false],
  ['hidden browser key and current approval', owner, true, 'unknown'],
  ['hidden browser key and empty list', empty, false, 'unknown'],
  ['server failure', err(500, 'error.server'), true],
  ['another app’s key with current approval', owner, true, 'foreign'],
  ['another app’s key with unreadable list', err(500, 'error.server'), true, 'foreign'],
];
const hostedOnly: Case[] = [
  ['null devices', { json: { devices: null } }, false],
  ['missing devices', { json: {} }, false],
  ['malformed devices', { json: { devices: {} } }, true],
  ['201 with empty devices', { status: 201, ...empty }, true],
  ['a challenge listing factors', upgrade(['totp']), true],
  ['a sign-in-required challenge', upgrade([], true), true],
  ['another app’s key with a sign-in-required challenge', upgrade([], true), true, 'foreign'],
];

// An ended session is not a step-up challenge.
test('Opening approvals with an ended session goes to sign-in with no prompt', async ({ page }) => {
  const noDialog = await watchFor(page, '[data-testid="upgrade-dialog"]');
  // The 401 may redirect before the card heading is observable.
  const card = await hostedPush(page, { subscription: 'matching', list: signedOut, waitForCard: false });
  await expectForcedForm(page, card.api.documents, card.url);
  await noDialog();
  expect(card.lists.length).toBeGreaterThan(0);
  expect(card.documents).toEqual([card.url, page.url()]);
  await expect(notice(page)).toHaveCount(0);
  await expect(turnOff(page)).toHaveCount(0);
  await expect(turnOn(page)).toHaveCount(0);
  expect(card.puts).toHaveLength(0);
  expect(card.deletes).toEqual([]);
  expect(card.commits).toHaveLength(0);
  expect(card.unsubscribed).toEqual([]);
  expect(await endpoint(page)).not.toBeNull();
});

for (const hosted of [true, false]) {
  const mode = hosted ? 'On the hosted page' : 'In an app';
  for (const [name, list, enabled, subscription = 'matching'] of hosted ? [...common, ...hostedOnly] : common) {
    test(`${mode}, approvals open ${enabled ? 'on' : 'off'}: ${name}`, async ({ page }) => {
      const noDialog = await watchFor(page, '[data-testid="upgrade-dialog"]');
      const card = await pushPage(page, { hosted, subscription, list });
      if (enabled) {
        await expect(page.getByRole('status')).toContainText(on);
        await expect(turnOff(page)).toBeEnabled();
        await expect(turnOn(page)).toHaveCount(0);
      } else {
        await expect(turnOn(page)).toBeEnabled();
        await expect(turnOff(page)).toHaveCount(0);
        await expect(page.getByText(on, { exact: true })).toHaveCount(0);
      }
      await expect(notice(page)).toHaveCount(0);
      await noDialog();
      expect(card.lists).toHaveLength(1);
      expect(card.documents).toEqual([card.url]);
      await expect(page).toHaveURL(card.url);
      expect(card.puts).toHaveLength(0);
      expect(card.deletes).toEqual([]);
      expect(card.commits).toHaveLength(0);
      expect(card.unsubscribed).toEqual([]);
      expect(await endpoint(page)).not.toBeNull();
    });
  }

  for (const subscription of ['matching', 'foreign'] as const) {
    test(`${mode}, Turn off removes the approvals of this person only, subscription: ${subscription}`, async ({ page }) => {
      const card = await pushPage(page, { hosted, subscription, list: owner });
      await expect(turnOff(page)).toBeEnabled();
      await expect(notice(page)).toHaveCount(0);
      const original = await endpoint(page);
      expect(original).not.toBeNull();
      expect(card.deletes).toEqual([]);
      await turnOff(page).click();
      await expect(turnOn(page)).toBeEnabled();
      await expect(page.getByText(on, { exact: true })).toHaveCount(0);
      await waitForRequestsSoFar(page);
      expect(card.deletes).toEqual(['DELETE ' + devices + '/desk/push']);
      expect(card.unsubscribed).toEqual([]);
      expect(await endpoint(page)).toBe(original);
      expect(card.puts).toHaveLength(0);
    });
  }

  for (const late of [false, true]) {
    test(`${mode}, a subscription of another app is replaced only on a click after the warning, found on ${late ? 'click' : 'opening'}`, async ({
      page,
    }) => {
      const noDialog = await watchFor(page, '[data-testid="upgrade-dialog"]');
      const card = await pushPage(page, { hosted, subscription: late ? 'none' : 'foreign', list: otherPerson });
      await expect(turnOn(page)).toBeEnabled();
      if (late) {
        await expect(notice(page)).toHaveCount(0);
        await subscribeElsewhere(page);
      }
      const original = await endpoint(page);
      expect(original).not.toBeNull();
      if (late) await turnOn(page).click();
      await expect(page.getByRole('status')).toHaveText(warning);
      await expect(notice(page)).toBeVisible();
      await expect(turnOn(page)).toBeEnabled();
      const message = await notice(page).boundingBox();
      const action = await turnOn(page).boundingBox();
      if (!message || !action) throw Error('Expected both the warning and the action on screen');
      expect(message.y).toBeLessThan(action.y);
      await waitForRequestsSoFar(page);
      expect(await endpoint(page)).toBe(original);
      expect(card.puts).toHaveLength(0);
      // Only the load case opens with an existing subscription.
      if (!late) expect(card.lists).toHaveLength(1);
      expect(card.deletes).toEqual([]);
      expect(card.unsubscribed).toEqual([]);
      await expect(turnOff(page)).toHaveCount(0);
      await expect(page.getByText(on, { exact: true })).toHaveCount(0);
      await noDialog();
      await expect(page).toHaveURL(card.url);
      expect(card.documents).toEqual([card.url]);

      await turnOn(page).click();
      await expect(page.getByRole('status')).toContainText(on);
      await expect(notice(page)).toHaveCount(0);
      const replacement = await endpoint(page);
      expect(replacement).not.toBeNull();
      expect(replacement).not.toBe(original);
      expect(await subscribedKey(page)).toBe(vapid);
      expect(card.unsubscribed).toEqual([original]);
      expect(card.deletes).toEqual([]);
      expect(card.puts).toHaveLength(1);
      expect(card.puts[0]?.postDataJSON()).toMatchObject({
        application_server_key: vapid,
        subscription: { endpoint: replacement },
      });
    });
  }
}

// Only a newly created replacement is discarded on failure.
for (const failure of ['cancelled step-up', 'refused PUT', 'changed person'] as const) {
  test(`Replacing the subscription of another app, then a ${failure}, leaves none and reopens off`, async ({ page }) => {
    const card = await hostedPush(page, {
      subscription: 'foreign',
      list: empty,
      firstPut: failure === 'cancelled step-up' ? upgrade(['totp']) : err(500, 'error.server'),
    });
    await expect(notice(page)).toBeVisible();
    expect(card.lists.length).toBeGreaterThan(0);
    const original = await endpoint(page);
    expect(original).not.toBeNull();
    expect(card.unsubscribed).toEqual([]);
    const changed = signedIn('person-two');
    if (failure === 'changed person') card.state.atProof.set(0, changed);
    const stopped = failure === 'changed person' ? await guardAction(page, card.api, changed) : undefined;

    await turnOn(page).click();
    if (stopped) {
      await stopped();
    } else if (failure === 'cancelled step-up') {
      await expect(dialog(page).getByTestId('upgrade-dialog-code')).toBeVisible();
      const replacement = await endpoint(page);
      expect(replacement).not.toBeNull();
      expect(replacement).not.toBe(original);
      expect(card.puts[0]?.postDataJSON()).toMatchObject({ subscription: { endpoint: replacement } });
      await button(dialog(page), 'Cancel').click();
      await expect(dialog(page)).toBeHidden();
    }

    // There is also a brief gap between releasing the old subscription and creating the new one.
    await expect.poll(() => card.unsubscribed).toEqual([original, expect.any(String)]);
    expect(await endpoint(page)).toBeNull();
    await waitForRequestsSoFar(page);
    const discarded = card.unsubscribed[1];
    expect(discarded).not.toBe(original);
    expect(card.puts).toHaveLength(stopped ? 0 : 1);
    if (!stopped) {
      expect(card.puts[0]?.postDataJSON()).toMatchObject({
        application_server_key: vapid,
        subscription: { endpoint: discarded },
      });
    }
    expect(card.commits).toHaveLength(0);
    expect(card.deletes).toEqual([]);
    expect(card.documents).toEqual([card.url]);
    await expect(page).toHaveURL(card.url);
    await page.reload();
    await expect(turnOn(page)).toBeEnabled();
    await expect(turnOff(page)).toHaveCount(0);
    await expect(notice(page)).toHaveCount(0);
    expect(await endpoint(page)).toBeNull();
    expect(card.documents).toEqual([card.url, card.url]);
  });
}

// The warning may be stale by the time the user acts on it.
test('A click after the warning keeps a subscription that now uses the key of this app', async ({ page }) => {
  const card = await hostedPush(page, { subscription: 'foreign', list: empty });
  await expect(notice(page)).toBeVisible();
  const original = await endpoint(page);
  expect(original).not.toBeNull();
  const current = await page.evaluate(
    async (bytes) => {
      const manager = (await navigator.serviceWorker.ready).pushManager;
      await (await manager.getSubscription())?.unsubscribe();
      return (await manager.subscribe({ userVisibleOnly: true, applicationServerKey: new Uint8Array(bytes) })).endpoint;
    },
    Array.from(Buffer.from(vapid, 'base64url')),
  );
  expect(current).not.toBe(original);
  await turnOn(page).click();
  await expect(page.getByRole('status')).toContainText(on);
  expect(card.unsubscribed).toEqual([original]);
  expect(await endpoint(page)).toBe(current);
  expect(card.puts).toHaveLength(1);
  expect(card.puts[0]?.postDataJSON()).toMatchObject({ subscription: { endpoint: current } });
  expect(card.deletes).toEqual([]);
});

test('Turn off removes nothing when the approvals are now on only in another browser', async ({ page }) => {
  const card = await pushPage(page, { subscription: 'matching', list: owner });
  await expect(turnOff(page)).toBeEnabled();
  const original = await endpoint(page);
  expect(original).not.toBeNull();
  card.state.list = otherPerson;
  const lookup = page.waitForResponse(
    (response) => new URL(response.url()).pathname === devices && response.request().method() === 'GET',
  );
  await turnOff(page).click();
  await (await lookup).finished();
  await expect(turnOn(page).or(page.getByRole('alert')).first()).toBeVisible();
  await waitForRequestsSoFar(page);
  expect(card.deletes).toEqual([]);
  expect(card.puts).toHaveLength(0);
  expect(await endpoint(page)).toBe(original);
});
