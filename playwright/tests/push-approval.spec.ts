import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, info, setupPasswordless } from './passwordless-approval.helpers';
import { type Answer, assertProof, enrolDeviceKey, err, mockRoute, proofHash, signed } from './push-runtime.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });
const id = 'approval-row';
const url = appOrigin + '/push/push-approval';
const row = (state = 'pending') => info({ state, ip: '203.0.113.9', attempts_left: 3 });
const number = (page: Page) => page.getByLabel('Number from the sign-in screen');
const approve = (page: Page) => page.getByRole('button', { name: 'Approve', exact: true });
const deny = (page: Page) => page.getByRole('button', { name: "This wasn't me", exact: true });
async function open(page: Page, infos: Answer[], decisions: Answer[] = []) {
  await enrolDeviceKey(page);
  // Keep the device id and IndexedDB enrolment, remove the sign-in used to obtain them.
  await page.evaluate(() => {
    for (const key of ['access', 'refresh', 'id']) localStorage.removeItem(key);
    sessionStorage.clear();
  });
  await page.context().clearCookies();
  const reads = await mockRoute(page, '/auth/push/approval/info', 'POST', (req, i) => {
    const body = signed(req);
    expect(req.headers().authorization).toBeUndefined();
    expect(body).toEqual({ challenge_id: id, proof: expect.any(String) });
    assertProof(body.proof, 'push_info', proofHash(id));
    const info = infos[Math.min(i, infos.length - 1)];
    if (!info) throw Error('Unexpected approval info request');
    return info;
  });
  const writes = await mockRoute(page, '/auth/push/approval/decide', 'POST', (req, i) => {
    const body = signed(req);
    expect(req.headers().authorization).toBeUndefined();
    if (body.decision === 'approve') {
      expect(body).toEqual({
        challenge_id: id,
        decision: 'approve',
        number: expect.stringMatching(/^\d{6}$/),
        proof: expect.any(String),
      });
      assertProof(body.proof, 'push_approve', proofHash(id, String(body.number)));
    } else {
      expect(body).toEqual({ challenge_id: id, decision: 'deny', proof: expect.any(String) });
      assertProof(body.proof, 'push_deny', proofHash(id));
    }
    if (!decisions[i]) throw Error('Unexpected approval decision');
    return decisions[i];
  });
  await page.goto(url + '?challenge_id=' + id);
  return { reads, writes };
}
const approved = 'Approved. Go back to the sign-in screen to continue. You can close this tab.';
const denied = "Sign-in refused. If you didn't try to sign in, change your password.";
for (const decision of ['approve', 'deny']) {
  test('REQ-4 ' + decision + ' is explicit, proof-bound and does not sign this browser in', async ({ page }) => {
    const { reads, writes } = await open(
      page,
      [{ json: row() }],
      [{ json: { state: decision === 'approve' ? 'approved' : 'denied' } }],
    );
    await expect(page.getByRole('heading', { name: 'Approve sign-in' })).toBeVisible();
    for (const detail of ['Acme Portal', 'Chrome', 'macOS', 'Lisbon, Portugal', '203.0.113.9'])
      await expect(page.getByText(detail, { exact: true })).toBeVisible();
    await expect(page.getByText(/2026/)).toBeVisible();
    await expect(approve(page)).toBeDisabled();
    expect(reads).toHaveLength(1);
    expect(writes).toHaveLength(0);
    if (decision === 'approve') {
      await number(page).pressSequentially('00481');
      await expect(approve(page)).toBeDisabled();
      await number(page).pressSequentially('2');
      await approve(page).click();
    } else await deny(page).click();
    await expect(page.getByRole('status')).toContainText(decision === 'approve' ? approved : denied);
    expect(writes).toHaveLength(1);
    const write = writes[0];
    if (!write) throw Error('Missing approval decision request');
    const answer = write.postDataJSON();
    expect(answer.decision).toBe(decision);
    if (decision === 'approve') expect(answer.number).toBe('004812');
    expect(await page.evaluate(() => localStorage.getItem('access'))).toBeNull();
  });
}
test('REQ-4 three wrong numbers consume the two remaining retries and close the form', async ({ page }) => {
  const { writes } = await open(
    page,
    [{ json: row() }],
    [2, 1, 0].map((attempts_left) => err(401, 'error.2fa.push.number.invalid', { attempts_left })),
  );
  for (const left of [2, 1, 0]) {
    await number(page).pressSequentially('111111');
    await approve(page).click();
    if (left) {
      await expect(page.getByRole('alert')).toHaveText(
        `That number doesn't match. ${left} ${left === 1 ? 'try' : 'tries'} left.`,
      );
      await expect(number(page)).toHaveValue('');
      await expect(approve(page)).toBeDisabled();
    }
  }
  await expect(page.getByRole('alert')).toHaveText('That was the last try. This sign-in request has ended.');
  await expect(number(page)).toHaveCount(0);
  expect(writes).toHaveLength(3);
});
const expired = 'This sign-in request has expired or was replaced by a newer one.';
const cannot = "This browser can't approve sign-ins. Open the request on the browser where you turned on sign-in approvals.";
const cases = [
  [410, 'error.2fa.push.expired', {}, expired],
  [409, 'error.2fa.push.decided', { state: 'approved' }, 'This sign-in was already approved.'],
  [409, 'error.2fa.push.decided', { state: 'denied' }, 'This sign-in was already refused.'],
  [409, 'error.2fa.push.decided', {}, 'This sign-in request was already answered.'],
  [400, 'error.device.proof.invalid', {}, cannot],
  [401, 'error.device.key.reused', {}, cannot],
] as const;
for (const phase of ['info', 'decide']) {
  for (const [status, error, extras, message] of cases) {
    test(`REQ-4 ${phase} ${error} · ${message}`, async ({ page }) => {
      const rejection = err(status, error, extras);
      await open(page, [phase === 'info' ? rejection : { json: row() }], [rejection]);
      if (phase === 'decide') await deny(page).click();
      await expect(page.getByText(message, { exact: true })).toBeVisible();
      await expect(approve(page)).toHaveCount(0);
    });
  }
}
for (const status of [429, 501, 503]) {
  test(`REQ-4 retry after info ${status} reads the request again`, async ({ page }) => {
    const { reads } = await open(page, [
      err(status, status === 501 ? 'error.2fa.push.not_configured' : 'unavailable'),
      { json: row() },
    ]);
    await expect(page.getByRole('alert')).toContainText(
      status === 429 ? 'Too many tries' : "We couldn't load the sign-in request",
    );
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(number(page)).toBeVisible();
    expect(reads).toHaveLength(2);
  });
}
for (const status of [429, 501, 503]) {
  test(`REQ-4 decision ${status} is not shown as an approval`, async ({ page }) => {
    const { writes } = await open(
      page,
      [{ json: row() }],
      [err(status, status === 501 ? 'error.2fa.push.not_configured' : 'unavailable')],
    );
    await deny(page).click();
    await expect(page.getByRole('alert')).toContainText(status === 429 ? 'Too many tries' : "We couldn't send your answer");
    expect(writes).toHaveLength(1);
    await expect(page.getByText(approved, { exact: true })).toHaveCount(0);
  });
}
for (const [state, message] of [
  ['expired', expired],
  ['approved', 'This sign-in was already approved.'],
  ['denied', 'This sign-in was already refused.'],
] as const) {
  test('REQ-4 info already ' + state + ' does not offer a decision', async ({ page }) => {
    const { writes } = await open(page, [{ json: row(state) }]);
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(approve(page)).toHaveCount(0);
    expect(writes).toEqual([]);
  });
}
for (const missingId of [true, false]) {
  test('REQ-4 no ' + (missingId ? 'challenge' : 'device key') + ' sends no approval request', async ({ page }) => {
    await setupPasswordless(page);
    const requests: string[] = [];
    await page.route('**/auth/push/approval/**', async (route) => {
      requests.push(route.request().url());
      await route.abort();
    });
    await page.goto(url + (missingId ? '' : '?challenge_id=c1'));
    await expect(
      page.getByText(missingId ? 'This link is missing its sign-in request.' : cannot, { exact: true }),
    ).toBeVisible();
    expect(requests).toEqual([]);
  });
}
