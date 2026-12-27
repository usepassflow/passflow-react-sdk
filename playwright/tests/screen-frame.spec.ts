import type { Page } from '@playwright/test';
import { keyFixture, requestFixture } from '../../src/test/bank-lock-fixtures';
import { expect, test } from '../fixture';
import {
  bankLockApi, keysPath, keysRegion, keysUrl, requestPath, requestRegion, requestsPath, requestUrl,
} from './bank-lock.helpers';
import { installApp, openApp } from './cookie-app.helpers';
import {
  corsHeaders, factorChallenge, factorPaths, installEnrollmentBoundary, onFactorPost, onState, screen, signInToFactor,
} from './enrollment-contract.helpers';
import { expectForm } from './hosted-page.helpers';
import { setupPasswordless } from './passwordless-approval.helpers';
import { pushPage } from './push-enrolment.helpers';
import { boundsOf, expectFramed } from './screen-frame.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

/** The development demo runs each mount effect twice under React StrictMode. */
const twice = (json: object) => [{ json }, { json }];

const openRequest = async (page: Page, request = requestFixture()) => {
  await bankLockApi(page, {
    [`GET ${requestPath}`]: twice(request),
    [`GET ${requestsPath}`]: twice({ requests: [], next_cursor: null }),
  });
  await page.goto(requestUrl);
  await expect(requestRegion(page)).toHaveAttribute('data-state', 'request');
};

test('the sign-in approvals page has the page frame', async ({ page }) => {
  await pushPage(page, { hosted: false });
  const card = page.getByTestId('push-enrolment');
  await expect(card).toHaveAttribute('data-state', 'idle');
  await expectFramed(page, card, 'Sign-in approvals');
});

test('the bank-lock keys page has the page frame', async ({ page }) => {
  await bankLockApi(page, { [`GET ${keysPath}`]: twice({ keys: [keyFixture()] }) });
  await page.goto(keysUrl);
  await expect(keysRegion(page)).toHaveAttribute('data-state', 'keys');
  await expectFramed(page, keysRegion(page), 'Bank-lock keys');
});

test('the bank-lock request page has the page frame', async ({ page }) => {
  await openRequest(page);
  await expectFramed(page, requestRegion(page), 'Delete the tenant');
});

test('a held invitation says who is invited and with which role', async ({ page }) => {
  const { payload } = requestFixture();
  await openRequest(page, requestFixture({
    action: 'invite.create',
    kind: 'invite.create',
    payload: { ...payload, kind: 'invite.create', args: { email: 'new@example.test', role: 'admin' } },
  }));
  await expect(requestRegion(page).getByRole('definition').filter({ hasText: /^new@example\.test as admin$/ })).toBeVisible();
});

test('the boxes of a four-digit texted code span the same width as six', async ({ page }) => {
  let digits = 6;
  await installEnrollmentBoundary(page);
  await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify' } }));
  await onFactorPost(page, factorPaths.challenge, (route) => route.fulfill({
    headers: corsHeaders,
    json: factorChallenge({
      method: 'sms_otp', suggested_method: 'sms_otp', code_sent_to: '***-***-1234', expires_in_minutes: 3, code_digits: digits,
    }),
  }));
  const edges = async () => {
    await signInToFactor(page);
    const boxes = screen(page, 'sent-code').locator('.passflow-field-otp-slots .passflow-field-otp');
    await expect(boxes).toHaveCount(digits);
    const first = await boundsOf(boxes.first());
    const last = await boundsOf(boxes.last());
    return { left: first.x, right: last.x + last.width };
  };

  const six = await edges();
  digits = 4;
  const four = await edges();
  expect.soft(Math.abs(four.left - six.left), 'shift of the left edge').toBeLessThanOrEqual(1);
  expect(Math.abs(four.right - six.right), 'shift of the right edge').toBeLessThanOrEqual(1);
});

// The demo's own signed-in pages: without a session they show the sign-in form.
test('the account page of the cookie demo asks a signed-out user to sign in', async ({ page }) => {
  const accountPage = '/cookie-app/return/account';
  await installApp(page);
  await openApp(page, 'return', {}, accountPage);
  await page.goto(accountPage);
  await expectForm(page);
  await expect(page.getByRole('button', { name: 'Request another code', exact: true })).toHaveCount(0);
});

for (const query of ['', '?flow=0']) {
  test(`the step-up demo asks a signed-out user to sign in at /step-up${query}`, async ({ page }) => {
    await setupPasswordless(page, { pkce: false });
    await page.goto(`/step-up${query}`);
    await expectForm(page);
    await expect(page.getByRole('button', { name: 'Load protected', exact: true })).toHaveCount(0);
  });
}
