import type { Page } from '@playwright/test';
import {
  keyBlocked,
  keyFixture,
  origin,
  requestFixture,
  requestId,
  rights,
  signStart,
  tenantId,
} from '../../src/test/bank-lock-fixtures';
import { expect } from '../fixture';
import {
  bankLockApi,
  button,
  cancelUpgrade,
  dialog,
  keysPath,
  keysRegion,
  keysUrl,
  requestPath,
  requestRegion,
  requestsPath,
  requestUrl,
  stepUpReply,
  submitTotp,
} from './bank-lock.helpers';
import { hold, watchFor } from './hosted-page.helpers';
import {
  account,
  address,
  changes,
  expectForcedForm,
  guardAction,
  infoPath,
  reopen,
  signedIn,
  signedOut,
  test,
  upgradePath,
} from './hosted-page-account.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { type Answer, err, mockRoute } from './push-runtime.helpers';
import { stubPasskey } from './two-factor-passkey.helpers';
import { stubRegisteredMethods } from './upgrade-held-factors.helpers';

const actions = {
  add: { label: 'Continue', path: keysPath + '/add/start' },
  remove: { label: 'Remove Desk key', path: keysPath + '/desk-key' },
  sign: { label: 'Sign with security key', path: requestPath + '/sign/start' },
  veto: { label: 'Veto', path: requestPath + '/veto' },
  // The fixture's request is someone else's, so the page says Reject.
  withdraw: { label: 'Reject', path: requestPath + '/cancel' },
};
type Action = keyof typeof actions;
const list = { json: { keys: [keyFixture()] } };
const openRequests = { json: { requests: [], next_cursor: null } };
const finished: Record<Action, Answer> = {
  // An allowed add starts the ceremony. Stop at a documented server answer, before a hardware prompt.
  add: err(400, origin),
  remove: { status: 204 },
  sign: { json: signStart() },
  veto: { json: requestFixture({ state: 'vetoed', vetoes: [{ user_id: 'person-one', at: '2026-12-06T10:00:00Z' }] }) },
  withdraw: { json: requestFixture({ state: 'cancelled' }) },
};
const outcome = {
  add: 'Add the key on the Passflow page.',
  remove: 'No bank-lock keys yet.',
  sign: 'Use security key',
  veto: 'Vetoed.',
  withdraw: 'Cancelled',
};
const same = { name: 'the same person', answer: signedIn() };
const challenge = (available_factors: string[] = ['totp'], sign_in_required = false): Answer => ({
  status: 403,
  json: { error: 'upgrade_required', acr_values: '2', max_age: 600, available_factors, sign_in_required, totp_digits: 8 },
});
// What the server sends when no factor can answer: the reason also in the header, and no age.
const unanswerable: Answer = {
  status: 403,
  json: { error: 'upgrade_required', acr_values: '2', available_factors: [], sign_in_required: false },
  headers: { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2"' },
};

function bankPage(page: Page, action: Action) {
  const keys = action === 'add' || action === 'remove';
  const region = keys ? keysRegion(page) : requestRegion(page);
  const { label, path } = actions[action];
  const read = keys ? keysPath : requestPath;
  const method = action === 'remove' ? 'DELETE' : 'POST';
  const data = keys
    ? list
    : {
        json: requestFixture({
          ...(action === 'veto' ? { state: 'waiting' as const } : {}),
          viewer: rights({ can_veto: action === 'veto', can_sign: action === 'sign', can_cancel: action === 'withdraw' }),
        }),
      };
  const events: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url()).pathname;
    if (req.method() !== 'OPTIONS' && (url === infoPath || url === upgradePath || url.includes('/user/bank-lock/'))) {
      events.push(req.method() + ' ' + url);
    }
  });
  const writes = () => events.filter((event) => /^(POST|DELETE|PUT|PATCH) .*\/user\/bank-lock\//.test(event));
  const write = method + ' ' + path;
  const ready = async () => {
    await expect(button(region, label)).toBeEnabled();
    await waitForRequestsSoFar(page);
  };
  // A key add writes from its name step.
  async function open() {
    if (action === 'add') await button(region, 'Add a key').click();
    await ready();
  }
  // Change the session only after any confirmation question is on screen.
  async function prepare() {
    await ready();
    if (action === 'add' || action === 'sign') return button(region, label);
    await button(region, label).click();
    const confirm = button(region.getByRole('group'), action === 'remove' ? 'Remove' : label);
    await expect(confirm).toBeEnabled();
    return confirm;
  }
  async function result() {
    await expect(region.getByText(outcome[action], { exact: true })).toBeVisible();
    await waitForRequestsSoFar(page);
  }
  async function blocked() {
    await expect(region.getByRole('alert')).toHaveText(reopen);
    await expect(button(region, 'Try again')).toBeEnabled();
    await expect(region.getByRole('button')).toHaveCount(1);
    await expect(region.getByRole('list')).toHaveCount(0);
    await expect(region.getByTestId('bank-lock-change')).toHaveCount(0);
    await expect(region.getByText('Desk key', { exact: true })).toHaveCount(0);
  }
  return { keys, region, path, read, method, data, events, writes, write, ready, open, prepare, result, blocked };
}

async function hosted(page: Page, action: Action, first = finished[action]) {
  const api = await account(page);
  const bank = bankPage(page, action);
  await mockRoute(page, bank.read, 'GET', () => bank.data);
  await mockRoute(page, requestsPath, 'GET', () => openRequests);
  await mockRoute(page, bank.path, bank.method, (_, i) => (i === 0 ? first : finished[action]));
  const url = bank.keys ? address('bank-lock/keys') : address('bank-lock', { tenant_id: tenantId, request_id: requestId });
  await page.goto(url);
  await bank.open();
  return { ...bank, api, url };
}

const readSession = 'POST ' + infoPath;

for (const action of Object.keys(actions) as Action[]) {
  for (const check of [same, ...changes]) {
    test(`Bank lock ${action} ${check === same ? 'goes through for' : 'stops when'} ${check.name}`, async ({ page }) => {
      const bank = await hosted(page, action);
      const commit = await bank.prepare();
      expect(bank.writes()).toEqual([]);
      const stopped = check === same ? undefined : await guardAction(page, bank.api, check.answer);
      bank.api.state.answer = check.answer;
      const before = bank.events.length;
      await commit.click();

      if (stopped) {
        await stopped();
        if (check.answer.status !== 401) await bank.blocked();
        expect(bank.writes()).toEqual([]);
      } else {
        await bank.result();
        expect(bank.writes()).toEqual([bank.write]);
        const events = bank.events.slice(before);
        expect(events[events.indexOf(bank.write) - 1]).toBe(readSession);
      }
    });
  }

  test(`Bank lock ${action} asks for no session when the app holds the tokens`, async ({ page }) => {
    const bank = bankPage(page, action);
    await bankLockApi(page, {
      ['GET ' + bank.read]: [bank.data, bank.data],
      ['GET ' + requestsPath]: [openRequests, openRequests],
      [bank.write]: [finished[action]],
    });
    await mockRoute(page, infoPath, 'POST', () => signedOut);
    await page.goto(bank.keys ? keysUrl : requestUrl);
    await bank.open();
    await (await bank.prepare()).click();
    await bank.result();
    expect(bank.writes()).toEqual([bank.write]);
    expect(bank.events).not.toContain(readSession);
  });
}

test('Use security key signs without another session check', async ({ page }) => {
  await stubPasskey(page);
  const bank = await hosted(page, 'sign');
  const complete = requestPath + '/sign/complete';
  await mockRoute(page, complete, 'POST', () => ({ json: requestFixture({ state: 'waiting', viewer: rights() }) }));
  await (await bank.prepare()).click();
  await bank.result();
  const before = bank.events.length;
  await button(bank.region, 'Use security key').click();
  await expect(bank.region.getByRole('status')).toHaveText('Signed.');
  await waitForRequestsSoFar(page);
  expect(bank.events.slice(before)).not.toContain(readSession);
  expect(bank.writes()).toEqual([bank.write, 'POST ' + complete]);
});

for (const action of ['remove', 'withdraw'] as const) {
  for (const retry of ['new person', 'failed', 'signed out'] as const) {
    test(`Bank lock ${action}: Try again checks the session before it loads the page: ${retry}`, async ({ page }) => {
      const bank = await hosted(page, action);
      const commit = await bank.prepare();
      bank.api.state.answer = signedIn('person-two');
      await commit.click();
      await bank.blocked();
      await waitForRequestsSoFar(page);
      expect(bank.writes()).toEqual([]);
      const before = bank.events.length;
      if (retry === 'failed') bank.api.state.answer = err(500, 'error.server');
      if (retry === 'signed out') bank.api.state.answer = signedOut;
      const release = await hold(page, infoPath);
      const check = page.waitForRequest('**' + infoPath);
      try {
        await button(bank.region, 'Try again').click();
        expect((await check).method()).toBe('POST');
        await expect(bank.region.getByRole('status')).toHaveText('Loading…');
        await waitForRequestsSoFar(page);
        expect(bank.events.slice(before).filter((event) => event.includes('/user/bank-lock/'))).toEqual([]);
      } finally {
        release();
      }
      if (retry === 'new person') {
        await bank.ready();
        expect(bank.events.slice(before)).toContain('GET ' + bank.read);
        await (await bank.prepare()).click();
        await bank.result();
        expect(bank.writes()).toEqual([bank.write]);
      } else {
        if (retry === 'failed') await bank.blocked();
        else await expectForcedForm(page, bank.api.documents, bank.url);
        await waitForRequestsSoFar(page);
        expect(bank.events.slice(before).filter((event) => event.includes('/user/bank-lock/'))).toEqual([]);
      }
    });
  }
}

test('Withdraw becomes Reject when the next person did not ask for the change', async ({ page }) => {
  const api = await account(page);
  const requested_by = { kind: 'user', user_id: 'person-one' } as const;
  await mockRoute(page, requestPath, 'GET', () => ({
    json: requestFixture({ requested_by, viewer: rights({ can_cancel: true }) }),
  }));
  await mockRoute(page, requestsPath, 'GET', () => openRequests);
  await page.goto(address('bank-lock', { tenant_id: tenantId, request_id: requestId }));
  const region = requestRegion(page);
  await button(region, 'Withdraw').click();
  api.state.answer = signedIn('person-two');
  await button(region.getByRole('group'), 'Withdraw').click();
  await expect(region.getByRole('alert')).toHaveText(reopen);
  await button(region, 'Try again').click();
  await expect(button(region, 'Reject')).toBeEnabled();
  await expect(button(region, 'Withdraw')).toHaveCount(0);
});

async function challenged(page: Page, action: 'add' | 'veto', listed = false) {
  const legacy = action === 'add' ? stepUpReply(403, keyBlocked) : stepUpReply(401, 'error.banklock.veto.step_up_required');
  const bank = await hosted(page, action, listed ? challenge() : legacy);
  // A legacy challenge can offer both held factors; an explicit list restricts them to TOTP.
  await stubRegisteredMethods(page);
  const commits = await mockRoute(page, upgradePath, 'POST', () => ({ status: 204 }));
  await (await bank.prepare()).click();
  const code = dialog(page).getByTestId('upgrade-dialog-code');
  await expect(code).toBeVisible();
  if (listed) {
    await expect(code).toHaveAttribute('maxlength', '8');
    await expect(dialog(page).getByTestId('upgrade-dialog-alternatives')).toHaveCount(0);
  }
  expect(bank.writes()).toEqual([bank.write]);
  async function verify() {
    if (!listed) return submitTotp(page);
    await code.fill('123456');
    await expect(button(dialog(page), 'Verify')).toBeDisabled();
    await code.fill('12345678');
  }
  return { ...bank, commits, verify };
}

for (const action of ['add', 'veto'] as const) {
  // The number of session reads does not matter. The page must wait for the answer,
  // not just start the read alongside the repeated write.
  test(`Bank lock ${action} is not sent again until the session is known after the code`, async ({ page }) => {
    const bank = await challenged(page, action);
    bank.api.state.answer = signedIn('person-two', '2');
    const release = await hold(page, infoPath);
    const check = page.waitForRequest('**' + infoPath);
    try {
      await bank.verify();
      expect((await check).method()).toBe('POST');
      await waitForRequestsSoFar(page);
      expect(bank.commits).toHaveLength(1);
      expect(bank.writes()).toEqual([bank.write]);
    } finally {
      release();
    }
    await expect(dialog(page)).toBeHidden();
    await bank.blocked();
    expect(bank.writes()).toEqual([bank.write]);
  });

  for (const check of [same, ...changes]) {
    test(`Bank lock ${action} after the code ${check === same ? 'goes through for' : 'stops when'} ${check.name}`, async ({
      page,
    }) => {
      const bank = await challenged(page, action, check === same);
      const stopped = check === same ? undefined : await guardAction(page, bank.api, check.answer);
      bank.api.state.answer = check === same ? signedIn('person-one', '2') : check.answer;
      await bank.verify();
      if (stopped) {
        await expect(dialog(page)).toBeHidden();
        await stopped();
        if (check.answer.status !== 401) await bank.blocked();
        expect(bank.writes()).toEqual([bank.write]);
      } else {
        if (action === 'add') {
          // The retry gets an origin refusal, so the prompt stays open instead of returning to the name step.
          await expect.poll(bank.writes).toEqual([bank.write, bank.write]);
          await waitForRequestsSoFar(page);
          await expect(page).toHaveURL(bank.url);
        } else {
          await expect(dialog(page)).toBeHidden();
          await bank.result();
        }
        expect(bank.writes()).toEqual([bank.write, bank.write]);
        const retry = bank.events.slice(bank.events.indexOf('POST ' + upgradePath) + 1);
        expect(retry[retry.indexOf(bank.write) - 1]).toBe(readSession);
      }
      expect(bank.commits).toHaveLength(1);
      expect(bank.commits[0]?.postData()).toContain(check === same ? '12345678' : '123456');
    });
  }

  test(`Bank lock ${action}: cancelling the code prompt brings the page back with no alert`, async ({ page }) => {
    const bank = await challenged(page, action);
    await cancelUpgrade(page);
    await bank.ready();
    await expect(bank.region.getByRole('alert')).toHaveCount(0);
    expect(bank.commits).toHaveLength(0);
    expect(bank.writes()).toEqual([bank.write]);
  });

  for (const fresh of [true, false]) {
    test(`Bank lock ${action} with no factor to offer ${fresh ? 'opens the sign-in form' : 'says that extra security is not set up'}`, async ({
      page,
    }) => {
      const bank = await hosted(page, action, fresh ? challenge([], true) : unanswerable);
      await stubRegisteredMethods(page);
      const noCode = await watchFor(page, '[data-testid="upgrade-dialog-code"]');
      await (await bank.prepare()).click();
      if (fresh) {
        await expectForcedForm(page, bank.api.documents, bank.url);
      } else {
        await expect(dialog(page).getByText("Extra security isn't set up", { exact: true })).toBeVisible();
        await button(dialog(page), 'Close').click();
        await expect(dialog(page)).toBeHidden();
        await expect(page).toHaveURL(bank.url);
        expect(bank.api.documents).toHaveLength(0);
      }
      await noCode();
      expect(bank.writes()).toEqual([bank.write]);
      expect(bank.events).not.toContain('POST ' + upgradePath);
    });
  }
}
