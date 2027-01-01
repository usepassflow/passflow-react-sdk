import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { errorBody, expectSignedIn, stopClock, tokens } from './email-verification.helpers';
import { factorChallenge, factorPaths, overCopy } from './enrollment-contract.helpers';
import { type Answer, err, factorBoundary, mockRoute, startPushLogin } from './push-runtime.helpers';
import { invitationRefusal, invited, signInWithoutInvitation } from './refused-invitation.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });
const id = 'push-row';
const wait = (fields: object = {}) =>
  factorChallenge({
    method: 'push_webpush',
    suggested_method: 'push_webpush',
    challenge_id: id,
    number_match: '482190',
    expires_in_seconds: 118,
    alternative_methods: ['totp'],
    ...fields,
  });
const pending = { json: { status: 'pending' } };
const approved = { json: { status: 'approved' } };
const expired = err(401, 'error.2fa.push.expired');
const denied = err(403, 'error.2fa.push.denied');
const other = (page: Page) => page.getByRole('button', { name: 'Use another way', exact: true });
const methods = (page: Page) => page.getByRole('list', { name: 'Other ways to sign in' });
async function setup(page: Page, replies: Answer[], seconds = 118) {
  const token = await factorBoundary(page);
  await mockRoute(page, factorPaths.challenge, 'POST', () => ({ json: wait({ expires_in_seconds: seconds }) }));
  return mockRoute(page, '/v2/auth/2fa/push/status', 'POST', (req, i) => {
    expect(req.postDataJSON()).toEqual({ challenge_id: id });
    expect(req.headers().authorization).toBe('Bearer ' + token);
    const reply = replies[Math.min(i, replies.length - 1)];
    if (!reply) throw Error('Unexpected push status request');
    return reply;
  });
}
for (const [name, statuses] of [
  ['pending then approved', [pending, pending, approved]],
  ['temporary outage', [err(500, 'error.internal'), approved]],
] as const) {
  test('signs in after ' + name, async ({ page }) => {
    const polls = await setup(page, [...statuses]);
    const session = tokens();
    const verifies = await mockRoute(page, factorPaths.passkey, 'POST', (req) => {
      const body = req.postDataJSON();
      expect(body).toMatchObject({ challenge_id: id, method: 'push_webpush' });
      expect(body.response ?? '').toBe('');
      return { json: session };
    });
    await startPushLogin(page);
    if (name === 'pending then approved') {
      const digits = page.getByRole('img', { name: 'Number to enter: 4 8 2 1 9 0' });
      await expect(digits).toHaveText(/482\s*190/);
      const timer = page.getByRole('timer');
      await expect(timer).toHaveText(/Expires in 1:5[678]/);
      expect(await digits.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(
        await timer.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      );
      await expect(other(page)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Back to sign in' })).toBeVisible();
    }
    // Three non-overlapping polls can exceed Playwright's default five-second assertion window.
    await expect(page.getByRole('heading', { name: 'Authentication complete' })).toBeVisible({ timeout: 15000 });
    await expectSignedIn(page, session);
    expect(polls).toHaveLength(statuses.length);
    expect(verifies).toHaveLength(1);
  });
}
test('a verify that does not succeed after approval shows the failed state, and Try again signs in', async ({ page }) => {
  const polls = await setup(page, [approved]);
  const session = tokens();
  const verifies = await mockRoute(page, factorPaths.passkey, 'POST', (_req, i) =>
    i === 0 ? err(409, 'error.2fa.push.pending') : { json: session },
  );
  await startPushLogin(page);
  await expect(page.getByRole('alert')).toContainText("We couldn't finish your sign-in");
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Authentication complete' })).toBeVisible();
  await expectSignedIn(page, session);
  expect(polls).toHaveLength(1);
  expect(verifies).toHaveLength(2);
});
test('REQ-3 an approved push refused by the app explains why and offers no retry', async ({ page }) => {
  const message = 'Ask your team to add you to this app.';
  await setup(page, [approved]);
  const verifies = await mockRoute(page, factorPaths.passkey, 'POST', () => ({
    status: 403,
    json: errorBody('error.api.login_gate.refused', message, 403, factorPaths.passkey),
  }));

  await startPushLogin(page);
  await expect(page.getByRole('alert')).toHaveText(message);
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/push/signin');
  await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
  expect(verifies).toHaveLength(1);
});

test('an approved push with a refused invitation ends the sign-in, and the next one goes without it', async ({ page }) => {
  await setup(page, [approved]);
  await mockRoute(page, factorPaths.passkey, 'POST', () => invitationRefusal as Answer);
  await startPushLogin(page, invited);
  await signInWithoutInvitation(page);
});
for (const via of ['status', 'verify']) {
  for (const [name, reply] of [
    ['denied', denied],
    ['expired', expired],
  ] as const) {
    test(via + ' ' + name + ' offers the matching way out', async ({ page }) => {
      await setup(page, [via === 'status' ? reply : approved]);
      if (via === 'verify') await mockRoute(page, factorPaths.passkey, 'POST', () => reply);
      await startPushLogin(page);
      if (name === 'denied') {
        await expect(page.getByRole('alert')).toContainText('Sign-in refused in your other browser');
        await page.getByRole('button', { name: 'Sign in again' }).click();
        await expect(page).toHaveURL((url) => url.pathname === '/push/signin');
      } else {
        await expect(page.getByRole('status')).toContainText('request expired');
        await expect(page.getByRole('button', { name: 'Send a new request' })).toBeEnabled();
        await other(page).click();
        await expect(methods(page)).toBeVisible();
      }
    });
  }
}
test('a local deadline stops polling and a resend shows the replacement number', async ({ page }) => {
  await stopClock(page);
  const polls = await setup(page, [pending], 2);
  const sends = await mockRoute(page, factorPaths.alternative, 'POST', () => ({
    json: wait({ challenge_id: 'new-row', number_match: '002801' }),
  }));
  await startPushLogin(page);
  await expect(page.getByRole('timer')).toContainText('0:02');
  await page.clock.runFor(1000);
  await expect(page.getByRole('timer')).toContainText('0:01');
  await page.clock.runFor(1000);
  const resend = page.getByRole('button', { name: 'Send a new request' });
  await expect(resend).toBeVisible();
  const count = polls.length;
  await page.clock.runFor(6000);
  expect(polls).toHaveLength(count);
  await resend.click();
  await expect(page.getByRole('img', { name: 'Number to enter: 0 0 2 8 0 1' })).toBeVisible();
  expect(sends.map((req) => req.postDataJSON())).toEqual([{ challenge_id: id, method: 'push_webpush', resend: true, relying_party_id: 'localhost' }]);
});
test('server expiry can be replaced and polling follows the new request', async ({ page }) => {
  const token = await factorBoundary(page);
  await mockRoute(page, factorPaths.challenge, 'POST', () => ({ json: wait() }));
  const polls = await mockRoute(page, '/v2/auth/2fa/push/status', 'POST', (req) => {
    expect(req.headers().authorization).toBe('Bearer ' + token);
    return req.postDataJSON().challenge_id === id ? expired : pending;
  });
  const sends = await mockRoute(page, factorPaths.alternative, 'POST', () => ({
    json: wait({ challenge_id: 'replacement', number_match: '009481', expires_in_seconds: 67 }),
  }));
  await startPushLogin(page);
  await expect(page.getByRole('status')).toContainText('request expired');
  await page.getByRole('button', { name: 'Send a new request' }).click();
  await expect(page.getByRole('img', { name: 'Number to enter: 0 0 9 4 8 1' })).toBeVisible();
  expect(sends.map((r) => r.postDataJSON())).toEqual([{ challenge_id: id, method: 'push_webpush', resend: true, relying_party_id: 'localhost' }]);
  await expect.poll(() => polls.map((r) => r.postDataJSON().challenge_id)).toContain('replacement');
});

test('an ended login cannot be renewed by resend', async ({ page }) => {
  await setup(page, [expired]);
  await mockRoute(page, factorPaths.alternative, 'POST', () => err(401, 'error.tfa.token.invalid'));
  await startPushLogin(page);
  await page.getByRole('button', { name: 'Send a new request' }).click();
  await expect(page.getByTestId('two-factor-ended')).toContainText(overCopy);
});
for (const unavailable of [true, false]) {
  test('switches to TOTP when push is ' + (unavailable ? 'unavailable' : 'waiting'), async ({ page }) => {
    await setup(page, [unavailable ? err(501, 'error.2fa.push.not_configured') : pending]);
    await mockRoute(page, factorPaths.alternative, 'POST', (req) => {
      expect(req.postDataJSON()).toEqual({ challenge_id: id, method: 'totp', relying_party_id: 'localhost' });
      return { json: factorChallenge({ challenge_id: 'totp-row', alternative_methods: ['push_webpush'] }) };
    });
    await startPushLogin(page);
    if (unavailable) await expect(page.getByText(/Sign-in approvals aren't available right now/)).toBeVisible();
    await other(page).click();
    await methods(page)
      .getByRole('button', { name: /^Authenticator app/i })
      .click();
    await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeVisible();
    await other(page).click();
    await expect(methods(page).getByRole('button', { name: /^Approve on another browser/i })).toBeVisible();
  });
}
