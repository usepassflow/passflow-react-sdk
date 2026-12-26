import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { drawnLeft } from './edges.helpers';
import { errorBody, jwt } from './email-verification.helpers';
import { appOrigin, corsHeaders } from './enrollment-contract.helpers';
import { waitForRequestsSoFar } from './network.helpers';

// An app's own page with the SDK's TwoFactorChallenge (src/dev-two-factor-challenge.tsx): the challenge names the
// authenticator's code length, and the code field, Verify and the auto-submit follow it.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const challengeUrl = `${appOrigin}/two-factor-challenge`;

// Any URL on the API's origin, seen when the page reads the challenge.
let api = '';

const challengeApi = async (page: Page, challenge: Record<string, unknown>) => {
  const verified: string[] = [];
  await page.route('**/v2/auth/2fa/**', async (route: Route) => {
    const request = route.request();
    api = request.url();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: { ...corsHeaders, 'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
      });
      return;
    }
    const path = new URL(request.url()).pathname;
    if (path === '/v2/auth/2fa/challenge') {
      await route.fulfill({
        headers: corsHeaders,
        json: { challenge_id: 'totp-challenge', method: 'totp', alternative_methods: [], ...challenge },
      });
      return;
    }
    if (path === '/v2/auth/2fa/verify') {
      verified.push(String((request.postDataJSON() as { response?: unknown }).response));
      await route.fulfill({
        headers: corsHeaders,
        json: {
          access_token: jwt({ type: 'access', aud: ['test_app_id'] }),
          refresh_token: jwt({ type: 'refresh', aud: ['test_app_id'] }),
        },
      });
      return;
    }
    await route.fulfill({ status: 501, headers: corsHeaders, json: { error: 'Not mocked' } });
  });
  return verified;
};

const codeField = (page: Page) => page.getByRole('textbox', { name: 'Enter the verification code' });
const boxes = (page: Page) => page.locator('.passflow-field-otp-slots .passflow-field-otp');
const verifyButton = (page: Page) => page.getByRole('button', { name: 'Verify', exact: true });
// The form submits a full code a short delay after its last digit. These tests hold the page's clock, so the delay
// passes only when they run the clock past it.
const holdClock = async (page: Page) => {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
};
const pastAutoSubmitDelay = async (page: Page) => {
  await page.clock.runFor(400);
  await waitForRequestsSoFar(page, api);
};

test('a challenge with no code length shows six boxes', async ({ page }) => {
  await challengeApi(page, {});
  await page.goto(challengeUrl);

  await expect(codeField(page)).toBeVisible();
  await expect(boxes(page)).toHaveCount(6);
  await expect(codeField(page)).toHaveAttribute('maxlength', '6');
});

test('an eight-digit authenticator shows eight boxes', async ({ page }) => {
  await challengeApi(page, { totp_digits: 8 });
  await page.goto(challengeUrl);

  await expect(boxes(page)).toHaveCount(8);
  await expect(codeField(page)).toHaveAttribute('maxlength', '8');
});

test('an emailed code has the length the server says, and submits on its last digit', async ({ page }) => {
  const verified = await challengeApi(page, { method: 'email_otp', code_digits: 4 });
  await page.goto(challengeUrl);

  await expect(boxes(page)).toHaveCount(4);
  await codeField(page).pressSequentially('1234');
  await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
  expect(verified).toEqual(['1234']);
});

const typeWrongCode = async (page: Page) => {
  await challengeApi(page, {});
  await page.route('**/v2/auth/2fa/verify', (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fallback()
      : route.fulfill({
          status: 401,
          headers: corsHeaders,
          json: errorBody('error.api.request.2fa_code.invalid', 'Wrong code', 401, '/v2/auth/2fa/verify'),
        }),
  );
  await page.goto(challengeUrl);
  await codeField(page).pressSequentially('123456');
  await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');
};

test('the first edit after a wrong code clears the error', async ({ page }) => {
  await typeWrongCode(page);
  const error = page.locator(`[id="${await codeField(page).getAttribute('aria-describedby')}"]`);
  await expect(error).toBeVisible();

  await codeField(page).press('Backspace');

  await expect(codeField(page)).not.toHaveAttribute('aria-invalid');
  await expect(error).toHaveCount(0);
});

test('the label and the error of a wrong code start at the left edge of the boxes', async ({ page }) => {
  await typeWrongCode(page);

  const firstBox = await drawnLeft(boxes(page).first());
  const label = await drawnLeft(page.getByText('Enter the verification code', { exact: true }));
  const error = await drawnLeft(page.locator(`[id="${await codeField(page).getAttribute('aria-describedby')}"]`));
  expect.soft(Math.abs(label - firstBox), 'label').toBeLessThanOrEqual(1);
  expect.soft(Math.abs(error - firstBox), 'error').toBeLessThanOrEqual(1);
});

test('Verify stays disabled until all eight digits are in', async ({ page }) => {
  await challengeApi(page, { totp_digits: 8 });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.goto(challengeUrl);
  await expect(codeField(page)).toBeVisible();
  // A full code submits by itself after a short delay, which takes Verify away. The clock stands still.
  await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'));

  await codeField(page).pressSequentially('123456');
  await expect(verifyButton(page)).toBeDisabled();
  await codeField(page).pressSequentially('7');
  await expect(verifyButton(page)).toBeDisabled();
  await codeField(page).pressSequentially('8');
  await expect(verifyButton(page)).toBeEnabled();
});

test('a full code submits by itself, once, and six digits do not', async ({ page }) => {
  const verified = await challengeApi(page, { totp_digits: 8 });
  await holdClock(page);
  await page.goto(challengeUrl);

  await codeField(page).pressSequentially('123456');
  await pastAutoSubmitDelay(page);
  expect(verified).toEqual([]);

  await codeField(page).pressSequentially('78');
  await pastAutoSubmitDelay(page);
  await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
  await pastAutoSubmitDelay(page);
  expect(verified).toEqual(['12345678']);
});

test('a code completed twice within the delay submits only the last one', async ({ page }) => {
  const verified = await challengeApi(page, { totp_digits: 8 });
  await holdClock(page);
  await page.goto(challengeUrl);

  await codeField(page).fill('12345678');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('9');

  await pastAutoSubmitDelay(page);
  await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
  expect(verified).toEqual(['12345679']);
});
