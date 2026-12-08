import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { expectSignedIn, jwt, tokens } from './email-verification.helpers';
import {
  corsHeaders,
  factorChallenge,
  factorPaths,
  failState,
  installEnrollmentBoundary,
  onFactorPost,
  onState,
  screen,
  signInToFactor,
} from './enrollment-contract.helpers';
import { appOrigin, setupPasswordless } from './passwordless-approval.helpers';

// A risky sign-in is stepped up with the existing second-factor screens: the server answers with a
// 2FA token instead of tokens (password sign-in) or instead of a code (a federated PKCE callback).
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const code = (page: Page) => page.getByRole('textbox', { name: 'Verification code', exact: true });
const trust = (page: Page) => page.getByRole('switch', { name: 'Trust this device' });

test('R4 an emailed-code step-up reaches the code screen with no trust option, and the code completes', async ({ page }) => {
  await installEnrollmentBoundary(page);
  await onState(page, (route) =>
    route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', device_trust_available: false } }),
  );
  const challenges: unknown[] = [];
  await onFactorPost(page, factorPaths.challenge, async (route) => {
    challenges.push(route.request().postDataJSON());
    await route.fulfill({
      headers: corsHeaders,
      json: factorChallenge({
        method: 'email_otp',
        suggested_method: 'email_otp',
        alternative_methods: [],
        code_sent_to: 'm***@example.com',
        expires_in_minutes: 5,
        device_trust_available: false,
      }),
    });
  });
  const answer = tokens();
  const verifies: Array<Record<string, unknown>> = [];
  await onFactorPost(page, factorPaths.passkey, async (route) => {
    verifies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ headers: corsHeaders, json: answer });
  });

  await signInToFactor(page);

  await expect(screen(page, 'sent-code')).toBeVisible();
  await expect(page.getByText('Enter the code we emailed you', { exact: true })).toBeVisible();
  await expect(code(page)).toBeVisible();
  await expect(trust(page)).toHaveCount(0);
  expect(challenges).toHaveLength(1);

  await code(page).pressSequentially('123456');

  await expectSignedIn(page, answer);
  expect(verifies).toHaveLength(1);
  expect(verifies[0]).toMatchObject({ method: 'email_otp', response: '123456' });
  expect(verifies[0]).not.toHaveProperty('trust_device');
});

test('R4 an enrolment refused with not_allowed under a step-up re-reads and lands on the code screen, not a crash', async ({
  page,
}) => {
  await installEnrollmentBoundary(page);
  let reads = 0;
  await onState(page, (route) =>
    route.fulfill({ headers: corsHeaders, json: { enrollment: ++reads === 1 ? 'direct' : 'verify', totp_digits: 6 } }),
  );
  await onFactorPost(page, '/auth/2fa/setup/begin', (route) => failState(route, 'error.2fa.enrollment.not_allowed', 403));

  await signInToFactor(page);
  await page.getByRole('button', { name: 'Get Started', exact: true }).click();

  await expect(code(page)).toBeVisible();
  expect(reads).toBe(2);
  await expect(screen(page, 'setup-code')).toHaveCount(0);
});

test('R4 a federated PKCE callback that lands with a 2FA token reaches the second factor and completes with the stored verifier', async ({
  page,
}) => {
  const appId = 'non-default-app';
  const verifier = 'test-verifier-' + 'v'.repeat(43);
  await setupPasswordless(page, { pkce: true });
  await page.addInitScript((stored) => {
    if (sessionStorage.getItem('pkce-landing-seeded')) return;
    sessionStorage.setItem('pkce-landing-seeded', '1');
    sessionStorage.setItem(
      'passflow_federated_pkce',
      JSON.stringify({ verifier: stored, scopes: ['openid', 'email'], expiresAt: Date.now() + 600_000 }),
    );
  }, verifier);
  await page.route('**/auth/2fa/**', (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: corsHeaders })
      : failState(route, 'error.not.implemented', 501),
  );
  await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', totp_digits: 6 } }));
  await onFactorPost(page, factorPaths.challenge, (route) =>
    route.fulfill({ headers: corsHeaders, json: factorChallenge({ totp_digits: 6 }) }),
  );
  const verifies: unknown[] = [];
  await page.route('**/auth/2fa/verify', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: { ...corsHeaders, 'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*' },
      });
      return;
    }
    verifies.push(route.request().postDataJSON());
    await route.fulfill({ headers: corsHeaders, json: { code: 'step-up-pkce-code' } });
  });
  const answer = tokens();
  const exchanges: string[] = [];
  await page.route('**/auth/pkce_exchange', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    exchanges.push(route.request().postData() ?? '');
    await route.fulfill({ headers: corsHeaders, json: answer });
  });
  const tfaToken = jwt({ type: 'tfa', aud: [appId], challenge_id: 'federated-step-up' });

  await page.goto(`${appOrigin}/web/signin?user_state=state&appid=${appId}#tfa_token=${encodeURIComponent(tfaToken)}`);

  await expect(page).toHaveURL((url) => url.pathname === '/web/two-factor-verify');
  await expect(code(page)).toBeVisible();
  await code(page).pressSequentially('123456');

  await expect.poll(() => exchanges.length).toBe(1);
  expect(verifies).toHaveLength(1);
  expect(exchanges[0]).toContain('step-up-pkce-code');
  expect(exchanges[0]).toContain(verifier);
  // The app stores the session, then goes to its default address.
  await expect(page.getByRole('heading', { name: 'Authentication complete' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('access'))).toBe(answer.access_token);
});
