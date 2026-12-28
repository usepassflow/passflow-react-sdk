import type { Locator, Page } from '@playwright/test';
import type { BankLockKeysPageProps, BankLockRequestPageProps } from '@/components/form/bank-lock';
import { expect, test } from '../fixture';
import {
  approvalUrl, closed, deferred, keyBlocked, keyFixture, notConfigured, origin, requestFixture, requestHash,
  rights, signHash, signStart,
} from '../../src/test/bank-lock-fixtures';
import {
  bankLockApi, button, cancelUpgrade, dialog, keysPath, keysRegion, keysUrl, mockTotpCommit,
  requestPath, requestRegion, requestsPath, requestUrl, stepUpReply, submitTotp,
} from './bank-lock.helpers';
import { type Answer, err } from './push-runtime.helpers';
import { stubKeyBrowser } from './security-keys.helpers';
import { passkeyPrompts } from './two-factor-passkey.helpers';
import { stubRegisteredMethods } from './upgrade-held-factors.helpers';

// REQ-19: the build's TypeScript check rejects a sign-in callback on either page.
type OffersSignInCallback<Props> = 'onSignInRequired' extends keyof Props
  ? (() => void) extends Props['onSignInRequired'] ? true : false
  : false;
type AssertBothFalse<T extends [false, false]> = T;
export type BankLockPageSignInContract = AssertBothFalse<[
  OffersSignInCallback<BankLockRequestPageProps>,
  OffersSignInCallback<BankLockKeysPageProps>,
]>;

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const read = `GET ${requestPath}`;
const listRequests = `GET ${requestsPath}`;
const listKeys = `GET ${keysPath}`;
// The development demo runs each mount effect twice under React StrictMode.
const mountReplies = <T>(answer: T) => [answer, answer];
const requestMountTraffic = [read, read, listRequests, listRequests];
const keysMountTraffic = [listKeys, listKeys];
const start = `POST ${requestPath}/sign/start`;
const cancel = `POST ${requestPath}/cancel`;
const veto = `POST ${requestPath}/veto`;
const add = `POST ${keysPath}/add/start`;
const remove = `DELETE ${keysPath}/desk-key`;
const keyName = (region: Locator) => region.getByRole('textbox', { name: 'Key name (optional)', exact: true });
/** Opens the step that asks for the key's name, and types it. */
const nameKey = async (region: Locator, name = '') => {
  await button(region, 'Add a key').click();
  await expect(keyName(region)).toBeFocused();
  await keyName(region).fill(name);
};
/** The screen of an added key: its name and one way on, and neither the list nor the form. */
const expectAdded = async (region: Locator, name: string) => {
  await expect(region).toHaveAttribute('data-state', 'added');
  await expect(region.getByRole('status')).toHaveText(`${name} was added.`);
  await expect(region.getByRole('button')).toHaveCount(1);
  await expect(button(region, 'Done')).toBeFocused();
  await expect(region.getByRole('list')).toHaveCount(0);
  await expect(region.getByRole('textbox')).toHaveCount(0);
};
/** What the server sends to start adding a key. */
const keyOptions = {
  public_key: {
    challenge: 'AQID',
    rp: { id: 'localhost', name: 'Passflow' },
    user: { id: 'AQ', name: 'user@example.test', displayName: 'user@example.test' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    excludeCredentials: [],
    attestation: 'direct',
  },
};
const sign = 'Sign with security key';
const unavailable = 'Bank lock is not available on this server.';
const requestList = { json: { requests: [], next_cursor: null } };
const deskList = { json: { keys: [keyFixture()] } };
const rejectQuestion = 'Reject this request? It will never run.';
/** The signed-in user of these tests asked for the change. */
const ownRequest = { kind: 'user', user_id: 'email-code-test-user', email: 'user@example.test' } as const;
const vetoQuestion = 'Veto this change? It will never run.';

test('REQ-1 REQ-6 REQ-7 shows loading, then request details after two demo mount reads with no timed calls', async ({ page }) => {
  await page.clock.install();
  const gate = deferred<Answer>();
  const api = await bankLockApi(page, { [read]: mountReplies(() => gate.promise), [listRequests]: mountReplies(requestList) });
  const region = requestRegion(page);

  await page.goto(requestUrl);
  try {
    await expect(page.getByRole('heading', { name: 'Locked change', level: 1 })).toBeVisible();
    await expect(region.getByRole('status')).toHaveText('Loading…');
    await expect(region.getByRole('button')).toHaveCount(0);
  } finally {
    gate.resolve({ json: requestFixture() });
  }

  await expect(page.getByRole('heading', { name: 'Delete the tenant', level: 1 })).toBeVisible();
  for (const text of ['Waiting for signatures', 'Asked by', 'owner@example.test', 'Expires', 'Dec 7, 2026, 10:00 AM']) {
    await expect(region.getByText(text, { exact: true })).toBeVisible();
  }
  await expect(region.getByTestId('bank-lock-change')).toContainText('tenant-1');
  expect(await region.getByTestId('bank-lock-hash').textContent()).toBe(requestHash);
  await expect(page.getByTestId('bank-lock-dev-requests')).toHaveText('Dev: 0 open requests');

  await page.clock.fastForward(5 * 60_000);
  expect(api.routes().sort()).toEqual([...requestMountTraffic].sort());
});

for (const [status, id, message] of [
  [404, 'error.banklock.request.not_found', 'Request not found.'],
  [501, notConfigured, unavailable],
] as const) {
  test(`REQ-1 REQ-10 request read ${status} shows its message without a button`, async ({ page }) => {
    await bankLockApi(page, { [read]: mountReplies(err(status, id)), [listRequests]: mountReplies(requestList) });

    await page.goto(requestUrl);

    const region = requestRegion(page);
    await expect(region).toHaveAttribute('data-state', 'failed');
    await expect(page.getByRole('heading', { level: 1, name: 'Locked change' })).toBeVisible();
    await expect(region.getByRole('alert')).toHaveText(message);
    await expect(region.getByRole('button')).toHaveCount(0);
  });
}

for (const [name, viewer, allowed] of [
  ['only sign', rights({ can_sign: true }), [sign]],
  ['only veto', rights({ can_veto: true }), ['Veto']],
  ['only reject', rights({ can_cancel: true }), ['Reject']],
  ['all denied', rights(), []],
  ['no viewer', undefined, []],
] as const) {
  test(`REQ-3 the request offers ${name} according to viewer rights`, async ({ page }) => {
    const request = viewer ? requestFixture({ viewer }) : requestFixture();
    await bankLockApi(page, { [read]: mountReplies({ json: request }), [listRequests]: mountReplies(requestList) });

    await page.goto(requestUrl);

    const region = requestRegion(page);
    await expect(region).toHaveAttribute('data-state', 'request');
    await expect(region.getByRole('button')).toHaveCount(allowed.length);
    for (const action of allowed) await expect(button(region, action)).toBeEnabled();
  });
}

test('REQ-3 REQ-5 the user who asked for the change withdraws it', async ({ page }) => {
  const own = requestFixture({ requested_by: ownRequest, viewer: rights({ can_cancel: true }) });
  await bankLockApi(page, {
    [read]: mountReplies({ json: own }),
    [listRequests]: mountReplies(requestList),
    [cancel]: [{ json: requestFixture({ state: 'cancelled', requested_by: ownRequest }) }],
  });
  await page.goto(requestUrl);
  const region = requestRegion(page);
  await button(region, 'Withdraw').click();
  await button(region.getByRole('group', { name: 'Withdraw this request? It will never run.' }), 'Withdraw').click();
  await expect(region.getByText('Cancelled', { exact: true })).toBeVisible();
});

test('REQ-4 REQ-6 Sign shows the start hash without touching a key and Back sends nothing', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.credentials, 'get', {
      value: () => {
        document.documentElement.setAttribute('data-key-prompt-called', 'true');
        return Promise.reject(new DOMException('Test refuses the ceremony', 'NotAllowedError'));
      },
    });
  });
  const api = await bankLockApi(page, {
    [read]: mountReplies({ json: requestFixture({ viewer: rights({ can_sign: true }) }) }),
    [listRequests]: mountReplies(requestList),
    [start]: [{ json: signStart() }],
  });
  await page.goto(requestUrl);
  const region = requestRegion(page);
  await button(region, sign).click();

  await expect(button(region, 'Use security key')).toBeEnabled();
  expect(await region.getByTestId('bank-lock-hash').textContent()).toBe(signHash);
  await expect(page.getByText('Touch your security key.', { exact: true })).toHaveCount(0);
  await expect(page.locator('[data-key-prompt-called]')).toHaveCount(0);
  expect(api.traffic.filter((entry) => entry.route === start)).toEqual([{ route: start, body: {} }]);

  await button(region, 'Back').click();

  await expect(region).toHaveAttribute('data-state', 'request');
  expect(await region.getByTestId('bank-lock-hash').textContent()).toBe(requestHash);
  await expect(page.locator('[data-key-prompt-called]')).toHaveCount(0);
  expect(api.routes().sort()).toEqual([...requestMountTraffic, start].sort());
});

test('REQ-7 REQ-11 sign origin refusal opens the server approval URL and Back restores the request', async ({ page }) => {
  const api = await bankLockApi(page, {
    [read]: mountReplies({ json: requestFixture({ viewer: rights({ can_sign: true }) }) }),
    [listRequests]: mountReplies(requestList),
    [start]: [err(400, origin)],
  });
  await page.goto(requestUrl);
  const region = requestRegion(page);
  await button(region, sign).click();

  await expect(region).toHaveAttribute('data-state', 'origin');
  await expect(region.getByText('Approve on the Passflow page.', { exact: true })).toBeVisible();
  await expect(region.getByRole('link', { name: 'Open the Passflow page' })).toHaveAttribute('href', approvalUrl);
  await button(region, 'Back').click();
  await expect(button(region, sign)).toBeEnabled();
  expect(api.routes().sort()).toEqual([...requestMountTraffic, start].sort());
});

test('a signer without a bank-lock key follows the link to the keys page and goes back to the request', async ({ page }) => {
  const held = { json: requestFixture({ viewer: rights({ can_sign: true }) }) };
  const api = await bankLockApi(page, {
    // Two visits, and the read that follows the refusal.
    [read]: [...mountReplies(held), held, ...mountReplies(held)],
    [listRequests]: [...mountReplies(requestList), ...mountReplies(requestList)],
    [start]: [err(403, 'error.banklock.no_key')],
    [listKeys]: mountReplies(deskList),
  });
  await page.goto(requestUrl);
  const region = requestRegion(page);
  await expect(button(region, sign)).toBeEnabled();
  await expect(region.getByRole('link')).toHaveCount(0);
  await button(region, sign).click();
  await expect(region.getByRole('alert')).toHaveText('Add a bank-lock key first.');
  // The refusal reads the request again: leave only after that read.
  await expect.poll(() => api.routes().filter((route) => route === read)).toHaveLength(3);
  await region.getByRole('link', { name: 'Add a bank-lock key', exact: true }).click();

  await expect(page).toHaveURL((url) => url.pathname === '/bank-lock/keys');
  await expect(keysRegion(page).getByRole('listitem')).toContainText('Desk key');
  await keysRegion(page).getByRole('link', { name: 'Back to the request', exact: true }).click();

  await expect(page).toHaveURL(requestUrl);
  await expect(button(region, sign)).toBeEnabled();
  expect(api.routes().sort()).toEqual([...requestMountTraffic, start, read, ...keysMountTraffic, ...requestMountTraffic].sort());
});

for (const result of ['cancelled', 'closed'] as const) {
  test(`REQ-5 REQ-7 REQ-12 rejection outcome: ${result}`, async ({ page }) => {
    const original = requestFixture({ viewer: rights({ can_cancel: true }) });
    const api = await bankLockApi(page, {
      [read]: [
        ...mountReplies({ json: original }),
        ...(result === 'closed' ? [{ json: requestFixture({ state: 'expired', viewer: rights() }) }] : []),
      ],
      [listRequests]: mountReplies(requestList),
      [cancel]: [result === 'closed' ? err(409, closed) : { json: requestFixture({ state: 'cancelled' }) }],
    });
    await page.goto(requestUrl);
    const region = requestRegion(page);
    await button(region, 'Reject').click();
    const group = region.getByRole('group', { name: rejectQuestion });
    const confirm = button(group, 'Reject');
    await expect(confirm).toBeFocused();
    expect(api.routes()).not.toContain(cancel);

    await confirm.click();

    await expect(region.getByText(result === 'closed' ? 'Expired' : 'Cancelled', { exact: true })).toBeVisible();
    await expect(region.getByRole('button', { name: 'Reject' })).toHaveCount(0);
    if (result === 'closed') await expect(region.getByRole('alert')).toHaveText('This request is closed.');
    else await expect(region.getByRole('alert')).toHaveCount(0);
    expect(api.traffic.filter((entry) => entry.route === cancel)).toEqual([{ route: cancel, body: {} }]);
    expect(api.routes().sort()).toEqual([...requestMountTraffic, cancel, ...(result === 'closed' ? [read] : [])].sort());
  });
}

test('REQ-7 REQ-10 rejection refused with 501 shows unavailability rather than request controls', async ({ page }) => {
  const api = await bankLockApi(page, {
    [read]: mountReplies({ json: requestFixture({ viewer: rights({ can_cancel: true }) }) }),
    [listRequests]: mountReplies(requestList),
    [cancel]: [err(501, notConfigured)],
  });
  await page.goto(requestUrl);
  const region = requestRegion(page);
  await button(region, 'Reject').click();
  await button(region.getByRole('group', { name: rejectQuestion }), 'Reject').click();

  await expect(region.getByRole('alert')).toHaveText(unavailable);
  await expect(region.getByRole('button')).toHaveCount(0);
  expect(api.routes().sort()).toEqual([...requestMountTraffic, cancel].sort());
});

for (const outcome of ['success', 'cancel'] as const) {
  test(`REQ-13 REQ-16 REQ-17 REQ-19 a challenged veto uses the provider dialog: ${outcome}`, async ({ page }) => {
    const api = await bankLockApi(page, {
      [read]: mountReplies({ json: requestFixture({ state: 'waiting', viewer: rights({ can_veto: true }) }) }),
      [listRequests]: mountReplies(requestList),
      [veto]: [stepUpReply(401, 'error.banklock.veto.step_up_required'), { json: requestFixture({
        state: 'vetoed', vetoes: [{ user_id: 'vetoer', at: '2026-12-06T10:00:00Z' }],
      }) }],
    });
    const commits = await mockTotpCommit(page);
    // The challenge names no factors, so the dialog offers the ones the server lists for the user.
    await stubRegisteredMethods(page);
    await page.goto(requestUrl);
    const region = requestRegion(page);
    await button(region, 'Veto').click();
    const confirm = button(region.getByRole('group', { name: vetoQuestion }), 'Veto');
    await expect(confirm).toBeFocused();
    expect(api.routes()).not.toContain(veto);

    await confirm.click();
    await expect(dialog(page)).toBeVisible();
    await expect(region.getByTestId('upgrade-dialog')).toHaveCount(0);
    expect(api.routes().filter((route) => route === veto)).toHaveLength(1);

    if (outcome === 'success') {
      await submitTotp(page);
      await expect(region.getByRole('status')).toHaveText('Vetoed.');
      await expect(region.getByText('Vetoed', { exact: true })).toBeVisible();
      expect(commits).toHaveLength(1);
      expect(commits[0]?.postData()).toContain('"123456"');
    } else {
      await cancelUpgrade(page);
      await expect(region.getByText('Signed, waiting to run', { exact: true })).toBeVisible();
      await expect(region.getByRole('status')).toHaveCount(0);
      expect(commits).toHaveLength(0);
    }

    await expect(region).toHaveAttribute('data-state', 'request');
    await expect(region.getByRole('alert')).toHaveCount(0);
    const attempts = outcome === 'success' ? [veto, veto] : [veto];
    expect(api.routes().sort()).toEqual([...requestMountTraffic, ...attempts].sort());
    expect(api.traffic.filter((entry) => entry.route === veto)).toEqual(attempts.map((route) => ({ route, body: {} })));
  });
}

for (const [kind, answer] of [
  ['listed', deskList], ['empty', { json: { keys: [] } }], ['unavailable', err(501, notConfigured)],
] as const) {
  test(`REQ-8 REQ-10 keys read: ${kind}`, async ({ page }) => {
    const api = await bankLockApi(page, { [listKeys]: mountReplies(answer) });

    await page.goto(keysUrl);

    const region = keysRegion(page);
    await expect(page.getByRole('heading', { name: 'Bank-lock keys', level: 1 })).toBeVisible();
    if (kind === 'unavailable') {
      await expect(region.getByRole('alert')).toHaveText(unavailable);
      await expect(region.getByRole('button')).toHaveCount(0);
    } else {
      await expect(button(region, 'Add a key')).toBeEnabled();
      await expect(region.getByRole('textbox')).toHaveCount(0);
      if (kind === 'listed') await expect(region.getByRole('list', { name: 'Bank-lock keys' }).getByRole('listitem')).toContainText('Desk key');
      else {
        await expect(region.getByRole('status')).toHaveText('No bank-lock keys yet.');
        await expect(region.getByRole('list')).toHaveCount(0);
      }
    }
    expect(api.routes()).toEqual(keysMountTraffic);
  });
}

test('REQ-8 REQ-9 removing a key requires confirmation and updates the list', async ({ page }) => {
  const api = await bankLockApi(page, { [listKeys]: mountReplies(deskList), [remove]: [{ status: 204 }] });
  await page.goto(keysUrl);
  const region = keysRegion(page);
  const removeDesk = button(region, 'Remove Desk key');
  const group = region.getByRole('group', { name: 'Remove Desk key? It can no longer sign.' });

  await removeDesk.click();
  await expect(button(group, 'Remove')).toBeFocused();
  expect(api.routes()).toEqual(keysMountTraffic);
  await button(group, 'Back').click();
  await expect(removeDesk).toBeEnabled();
  expect(api.routes()).toEqual(keysMountTraffic);

  await removeDesk.click();
  await button(group, 'Remove').click();
  await expect(region.getByRole('status')).toHaveText('No bank-lock keys yet.');
  await expect(region.getByTestId('bank-lock-key-desk-key')).toHaveCount(0);
  expect(api.routes()).toEqual([...keysMountTraffic, remove]);
});

test('REQ-12 a failed removal keeps its question, with the reason, and can be tried again', async ({ page }) => {
  const api = await bankLockApi(page, {
    [listKeys]: mountReplies(deskList),
    [remove]: [err(500, 'error.server'), { status: 204 }],
  });
  await page.goto(keysUrl);
  const region = keysRegion(page);
  await button(region, 'Remove Desk key').click();
  const group = region.getByRole('group', { name: 'Remove Desk key? It can no longer sign.' });
  await button(group, 'Remove').click();

  await expect(group.getByRole('alert')).toHaveText('Something went wrong. Try again later.');
  await expect(button(group, 'Remove')).toBeFocused();
  await expect(region.getByRole('list')).toHaveCount(0);

  await button(group, 'Remove').click();
  await expect(region.getByRole('status')).toHaveText('No bank-lock keys yet.');
  await expect(region.getByRole('alert')).toHaveCount(0);
  expect(api.routes()).toEqual([...keysMountTraffic, remove, remove]);
});

for (const outcome of ['cancel-step-up', 'wrong-origin', 'not-configured'] as const) {
  test(`REQ-8 REQ-10 REQ-11 REQ-16 REQ-17 key add outcome: ${outcome}`, async ({ page }) => {
    const answer = outcome === 'cancel-step-up' ? stepUpReply(403, keyBlocked)
      : outcome === 'wrong-origin' ? err(400, origin) : err(501, notConfigured);
    const api = await bankLockApi(page, { [listKeys]: mountReplies(deskList), [add]: [answer] });
    // The step-up challenge names no factors, so the dialog offers the ones the server lists for the user.
    if (outcome === 'cancel-step-up') await stubRegisteredMethods(page);
    await page.goto(keysUrl);
    const region = keysRegion(page);
    await nameKey(region, '  Travel key  ');
    await button(region, 'Continue').click();

    if (outcome === 'cancel-step-up') {
      await expect(dialog(page)).toBeVisible();
      await expect(region).toHaveAttribute('data-state', 'loading');
      await expect(region.getByRole('status', { includeHidden: true })).toHaveText('Loading…');
      await cancelUpgrade(page);
      await expect(region).toHaveAttribute('data-state', 'name');
      await expect(keyName(region)).toHaveValue('  Travel key  ');
      await expect(region.getByRole('alert')).toHaveCount(0);
      await button(region, 'Cancel').click();
    } else if (outcome === 'wrong-origin') {
      await expect(region).toHaveAttribute('data-state', 'origin');
      await expect(region.getByText('Add the key on the Passflow page.', { exact: true })).toBeVisible();
      await expect(region.getByRole('link')).toHaveCount(0);
      await button(region, 'Back').click();
    } else {
      await expect(region.getByRole('alert')).toHaveText(unavailable);
      await expect(region.getByRole('button')).toHaveCount(0);
    }

    if (outcome !== 'not-configured') {
      await expect(region).toHaveAttribute('data-state', 'keys');
      await expect(region.getByRole('listitem')).toContainText('Desk key');
      await expect(region.getByRole('alert')).toHaveCount(0);
      await expect(region.getByRole('status')).toHaveCount(0);
    }
    expect(api.routes()).toEqual([...keysMountTraffic, add]);
    expect(api.traffic.find((entry) => entry.route === add)?.body).toEqual({ name: 'Travel key' });
  });
}

test('REQ-12 a refused key answer comes back to the name step with one alert', async ({ page }) => {
  const api = await bankLockApi(page, {
    [listKeys]: mountReplies(deskList),
    [add]: [err(400, 'error.banklock.key.invalid')],
  });
  await page.goto(keysUrl);
  const region = keysRegion(page);
  await nameKey(region, '   ');
  await button(region, 'Continue').click();

  await expect(region).toHaveAttribute('data-state', 'name');
  await expect(region.getByRole('list')).toHaveCount(0);
  await expect(region.getByRole('alert')).toHaveText("The key's answer was refused. Try again.");
  expect(api.routes()).toEqual([...keysMountTraffic, add]);
  expect(api.traffic.find((entry) => entry.route === add)?.body).toEqual({});
});

test('a key add refused after a passed step-up closes the dialog and shows the page\'s own error', async ({ page }) => {
  const api = await bankLockApi(page, {
    [listKeys]: mountReplies(deskList),
    [add]: [stepUpReply(403, keyBlocked), err(409, 'error.banklock.key.invalid')],
  });
  const commits = await mockTotpCommit(page);
  await stubRegisteredMethods(page);
  await page.goto(keysUrl);
  const region = keysRegion(page);
  await nameKey(region);
  await button(region, 'Continue').click();
  await expect(dialog(page)).toBeVisible();
  await submitTotp(page);

  await expect(region.getByRole('alert')).toHaveText("The key's answer was refused. Try again.");
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(region, 'Continue')).toBeEnabled();
  expect(commits).toHaveLength(1);
  expect(api.routes()).toEqual([...keysMountTraffic, add, add]);
});

test('the typed key name stays when the browser\'s key prompt is closed', async ({ page }) => {
  await stubKeyBrowser(page, 'signup', true);
  await bankLockApi(page, { [listKeys]: mountReplies(deskList), [add]: [{ json: keyOptions }] });
  await page.goto(keysUrl);
  const region = keysRegion(page);
  await nameKey(region, 'Travel key');
  await button(region, 'Continue').click();

  await expect.poll(() => passkeyPrompts(page)).toBe(1);
  await expect(region.getByRole('alert')).toHaveText('The key prompt closed. Try again.');
  await expect(keyName(region)).toHaveValue('Travel key');
  await expect(keyName(region)).toBeFocused();
});

test('adding a key shows one step per screen: the name, the touch, the added key, the list', async ({ page }) => {
  await stubKeyBrowser(page, 'signup');
  const started = deferred<Answer>();
  const api = await bankLockApi(page, {
    [listKeys]: mountReplies(deskList),
    [add]: [err(400, 'error.banklock.key.invalid'), () => started.promise],
    // The server's name for the key is the one shown.
    [`POST ${keysPath}/add/complete`]: [{ status: 201, json: keyFixture({ id: 'travel-key', name: 'Travel key 2' }) }],
  });
  await page.goto(`${keysUrl}?tenant_id=tenant-1&request_id=request-1`);
  const region = keysRegion(page);
  const backToRequest = region.getByRole('link', { name: 'Back to the request', exact: true });
  await expect(backToRequest).toBeVisible();

  await nameKey(region, 'Forgotten');
  await expect(region.getByRole('list')).toHaveCount(0);
  await button(region, 'Cancel').click();
  await expect(region.getByRole('listitem')).toHaveCount(1);
  expect(api.routes()).toEqual(keysMountTraffic);

  await button(region, 'Add a key').click();
  await expect(keyName(region)).toHaveValue('');
  await keyName(region).fill('Travel key');
  await keyName(region).press('Enter');
  await expect(region.getByRole('alert')).toHaveText("The key's answer was refused. Try again.");
  await expect(keyName(region)).toHaveValue('Travel key');

  await button(region, 'Continue').click();
  await expect(region.getByRole('status')).toHaveText('Touch your security key.');
  await expect(region.getByRole('button')).toHaveCount(0);
  started.resolve({ json: keyOptions });

  await expectAdded(region, 'Travel key 2');
  await expect(backToRequest).toBeVisible();
  await button(region, 'Done').click();
  await expect(region.getByRole('listitem')).toHaveCount(2);
  await expect(region.getByRole('status')).toHaveCount(0);

  await button(region, 'Add a key').click();
  await expect(keyName(region)).toHaveValue('');
  expect(api.traffic.filter(({ route }) => route === add)).toMatchObject([
    { body: { name: 'Travel key' } },
    { body: { name: 'Travel key' } },
  ]);
});

for (const url of [requestUrl, keysUrl]) {
  test(`REQ-1 REQ-8 signed-out demo sends no bank-lock request at ${new URL(url).pathname}`, async ({ page }) => {
    const api = await bankLockApi(page, {}, false);
    await page.goto(url);
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(1);
    expect(api.routes()).toEqual([]);
  });
}

test.describe("the README's examples inside a page of the app", () => {
  const ownKeysUrl = keysUrl.replace('/bank-lock/', '/bank-lock/in-page/');
  const ownRequestUrl = requestUrl.replace('/bank-lock?', '/bank-lock/in-page?');

  /** The app's page has the only `main`, and the card's title is an `h2` in it. */
  async function expectCardInPage(page: Page, title: string) {
    const main = page.getByRole('main');
    await expect(main).toHaveCount(1);
    await expect(main.getByRole('heading', { name: title, level: 2, exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(0);
  }

  test('the keys example lists a key, and adding one asks for its name and then for the key', async ({ page }) => {
    await stubKeyBrowser(page, 'signup');
    const started = deferred<Answer>();
    const added = `POST ${keysPath}/add/complete`;
    await bankLockApi(page, {
      [listKeys]: mountReplies(deskList),
      [add]: [() => started.promise],
      [added]: [{ status: 201, json: keyFixture({ id: 'travel-key', name: 'Travel key' }) }],
    });
    await page.goto(ownKeysUrl);
    const region = keysRegion(page);
    await expect(region.getByRole('listitem')).toContainText('Desk key');
    await expectCardInPage(page, 'Bank-lock keys');

    await nameKey(region);
    await button(region, 'Continue').click();
    await expect(region.getByRole('status')).toHaveText('Touch your security key.');
    started.resolve({
      json: {
        public_key: {
          challenge: 'AQID',
          rp: { id: 'localhost', name: 'Passflow' },
          user: { id: 'AQ', name: 'user@example.test', displayName: 'user@example.test' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        },
      },
    });

    await expectAdded(region, 'Travel key');
    expect(await passkeyPrompts(page)).toBe(1);
    await button(region, 'Done').click();
    await expect(region.getByRole('listitem')).toHaveCount(2);
  });

  test('the keys example shows loading while the step-up dialog is open, and the name step after it', async ({ page }) => {
    const api = await bankLockApi(page, { [listKeys]: mountReplies(deskList), [add]: [stepUpReply(403, keyBlocked)] });
    await stubRegisteredMethods(page);
    await page.goto(ownKeysUrl);
    const region = keysRegion(page);
    await nameKey(region);
    await button(region, 'Continue').click();

    await expect(dialog(page)).toBeVisible();
    // The open dialog hides the page behind it from assistive technology.
    await expect(region.getByRole('status', { includeHidden: true })).toHaveText('Loading…');
    await cancelUpgrade(page);

    await expect(keyName(region)).toBeVisible();
    await expect(button(region, 'Continue')).toBeEnabled();
    await expect(region.getByRole('status')).toHaveCount(0);
    expect(api.routes()).toEqual([...keysMountTraffic, add]);
  });

  test("the request example shows the change with the viewer's action", async ({ page }) => {
    const own = requestFixture({ requested_by: ownRequest, viewer: rights({ can_cancel: true }) });
    const api = await bankLockApi(page, { [read]: mountReplies({ json: own }) });
    await page.goto(ownRequestUrl);
    const region = requestRegion(page);

    await expect(button(region, 'Withdraw')).toBeEnabled();
    await expect(region.getByTestId('bank-lock-change')).toContainText('tenant-1');
    await expectCardInPage(page, 'Delete the tenant');
    expect(api.routes()).toEqual([read, read]);
  });
});

for (const [where, path] of [['page', '/bank-lock'], ['in-page example', '/bank-lock/in-page']] as const) {
  test(`a sign start that answers after the ${where} moved to another request does not show there`, async ({ page }) => {
    const otherHash = 'c'.repeat(64);
    const other = requestFixture({
      id: 'request-2', tenant_id: 'tenant-2', payload_hash: otherHash, viewer: rights({ can_sign: true }),
    });
    const started = deferred<Answer>();
    const api = await bankLockApi(page, {
      [read]: mountReplies({ json: requestFixture({ viewer: rights({ can_sign: true }) }) }),
      [listRequests]: mountReplies(requestList),
      [start]: [() => started.promise],
      'GET /user/bank-lock/tenants/tenant-2/requests/request-2': mountReplies({ json: other }),
      'GET /user/bank-lock/tenants/tenant-2/requests': mountReplies(requestList),
    });
    await page.goto(requestUrl.replace('/bank-lock?', `${path}?`));
    const region = requestRegion(page);
    const hash = region.getByTestId('bank-lock-hash');
    await expect(hash).toHaveText(requestHash);
    await button(region, sign).click();
    await expect.poll(() => api.routes()).toContain(start);

    await page.evaluate((address) => {
      window.history.pushState(null, '', address);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, `${path}?tenant_id=tenant-2&request_id=request-2`);
    await expect(hash).toHaveText(otherHash);

    const answered = page.waitForResponse((response) =>
      response.request().method() === 'POST' && response.url().endsWith('/sign/start'));
    started.resolve({ json: signStart() });
    await (await answered).finished();
    // Two frames, so that an answer that does reach the screen is drawn before the checks.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

    await expect(region).toHaveAttribute('data-state', 'request');
    await expect(hash).toHaveText(otherHash);
    await expect(button(region, 'Use security key')).toHaveCount(0);
    await expect(button(region, sign)).toBeEnabled();
  });
}
