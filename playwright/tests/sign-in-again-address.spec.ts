import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { jwt } from './email-verification.helpers';
import {
  corsHeaders,
  factorPaths,
  installEnrollmentBoundary,
  onFactorPost,
  onState,
  screen,
} from './enrollment-contract.helpers';
import { failure, respond } from './enrollment-runtime.helpers';
import { appOrigin, expiresAt, MATCH_CODE, OTP, setupPasswordless, WAITING_COPY } from './passwordless-approval.helpers';
import appSettings from './responses/app-settings-default.json';

// A person who gives up one sign-in and starts another with a different address must see and use only the new one.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const oldEmail = 'mailbox@example.com';
const phone = '+14155552671';

/** An app that signs in by email, with a link or a code, and by a texted code. Records every start. */
const emailAndPhoneApp = async (page: Page, emailChallenge: 'magic_link' | 'otp') => {
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: {
        ...appSettings,
        active: true,
        pkce_enabled: emailChallenge === 'magic_link',
        force_passwordless_login: false,
        auth_strategies: [
          { type: 'internal', strategy: { identity: 'email', challenge: emailChallenge, transport: 'email' } },
          { type: 'internal', strategy: { identity: 'phone', challenge: 'otp', transport: 'sms' } },
        ],
      },
    }),
  );
  const starts: Record<string, unknown>[] = [];
  await page.route('**/auth/passwordless/start', (route) => {
    starts.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        challenge_id: `row-${starts.length}`,
        expires_at: expiresAt,
        ...(starts.length === 1 && { match_code: MATCH_CODE }),
      },
    });
  });
  return starts;
};

const signInByPhone = async (page: Page, starts: Record<string, unknown>[]) => {
  await expect(page).toHaveURL((url) => url.pathname === '/web/signin' && url.searchParams.get('keep') === 'this');
  await page.getByRole('button', { name: 'Use phone' }).click();
  await page.getByLabel('Phone number', { exact: true }).fill(phone);
  await page.getByRole('button', { name: 'Sign In with SMS code', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeVisible();
  await expect(page.getByText('Verify your phone', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: phone })).toBeVisible();
  await expect(page.getByText(oldEmail)).toHaveCount(0);

  await page.clock.runFor(31_000);
  await page.getByRole('button', { name: 'Resend' }).click();
  await expect.poll(() => starts.length).toBe(3);
  for (const body of starts.slice(1)) {
    expect(body).toMatchObject({ phone, challenge_type: 'otp' });
    expect(body).not.toHaveProperty('email');
  }
};

/** A sign-in by emailed link that was denied, and "Start again". */
const deniedLink = async (page: Page) => {
  await setupPasswordless(page);
  const starts = await emailAndPhoneApp(page, 'magic_link');
  let denied = false;
  await page.route('**/auth/passwordless/status', (route) =>
    route.fulfill({ json: { status: denied ? 'denied' : 'pending' } }),
  );
  await page.goto(`${appOrigin}/web/signin?keep=this`);
  await page.getByLabel('Email', { exact: true }).fill(oldEmail);
  await page.getByRole('button', { name: 'Sign In with email link', exact: true }).click();
  await expect(page.getByText(WAITING_COPY, { exact: true })).toBeVisible();
  denied = true;
  await page.clock.runFor(3_100);
  await page.getByRole('button', { name: 'Start again', exact: true }).click();
  return starts;
};

/** A sign-in by emailed code that owes a second factor whose text cannot be sent, and "Back to sign in". */
const leftSecondFactor = async (page: Page) => {
  await installEnrollmentBoundary(page);
  await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify' } }));
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, failure('error.2fa.sms.quota.exceeded', 429)));
  const starts = await emailAndPhoneApp(page, 'otp');
  await page.route('**/auth/passwordless/complete', (route) =>
    route.fulfill({
      json: { requires_2fa: true, tfa_token: jwt({ type: 'tfa', challenge_id: 'factor-row' }), challenge_id: 'factor-row' },
    }),
  );
  await page.goto(`${appOrigin}/web/signin?keep=this`);
  await page.getByLabel('Email', { exact: true }).fill(oldEmail);
  await page.getByRole('button', { name: 'Sign In with email code', exact: true }).click();
  await page.getByRole('textbox', { name: 'Verification code' }).fill(OTP);
  await screen(page, 'refused').getByRole('button', { name: 'Back to sign in', exact: true }).click();
  return starts;
};

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test('"Start again" after a denied link forgets the old email: a phone number replaces it', async ({ page }) => {
  await signInByPhone(page, await deniedLink(page));
});

test('"Back to sign in" from the second factor forgets the old email: a phone number replaces it', async ({ page }) => {
  await signInByPhone(page, await leftSecondFactor(page));
});

test('A sign-up by phone number ignores an email left in the URL', async ({ page }) => {
  await setupPasswordless(page);
  const starts = await emailAndPhoneApp(page, 'otp');
  await page.goto(`${appOrigin}/web/signup?${new URLSearchParams({ email: oldEmail })}`);
  await page.getByRole('button', { name: 'Use phone' }).click();
  await page.getByLabel('Phone number', { exact: true }).fill(phone);
  await page.getByRole('button', { name: 'Sign Up with SMS code', exact: true }).click();
  await expect(page.getByRole('button', { name: phone })).toBeVisible();
  await expect(page.getByText(oldEmail)).toHaveCount(0);
  expect(starts).toEqual([expect.objectContaining({ phone })]);
});
