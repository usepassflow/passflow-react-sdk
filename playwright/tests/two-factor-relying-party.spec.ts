import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { errorBody, tokens } from './email-verification.helpers';
import {
  appOrigin,
  chooseRecoveryMethod,
  corsHeaders,
  factorChallenge,
  factorPaths,
  onFactorPost,
  onState,
  screen,
} from './enrollment-contract.helpers';
import { begin, land, ok, respond, runtime } from './enrollment-runtime.helpers';
import { expectedAssertion, passkeyPrompts, publicKeyOptions, stubPasskey } from './two-factor-passkey.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

type Body = Record<string, unknown>;

test.describe('sign-in flow relying party', () => {
  test('the challenge request and a switch carry the relying party the first factor uses', async ({ page }) => {
    await runtime(page, 'verify');
    const bodies: Array<{ path: string; body: Body }> = [];
    const capture = (path: string, answer: Body) =>
      onFactorPost(page, path, async (route) => {
        bodies.push({ path, body: route.request().postDataJSON() as Body });
        await route.fulfill({ headers: corsHeaders, json: answer });
      });
    await capture(factorPaths.challenge, factorChallenge());
    await capture(
      factorPaths.alternative,
      factorChallenge({ challenge_id: 'recovery-factor-challenge', method: 'recovery_codes', alternative_methods: ['totp'] }),
    );

    await land(page, 'verify');
    await chooseRecoveryMethod(page);
    await expect(page.getByRole('textbox', { name: 'Recovery Code', exact: true })).toBeVisible();

    // The demo passes no relying party, so the flow uses the page's host, as the first factor's passkey does.
    expect(bodies).toEqual([
      { path: factorPaths.challenge, body: expect.objectContaining({ relying_party_id: 'localhost' }) },
      {
        path: factorPaths.alternative,
        body: expect.objectContaining({ method: 'recovery_codes', relying_party_id: 'localhost' }),
      },
    ]);
  });
});

test.describe('challenge on an app page', () => {
  const passkeyChallenge = factorChallenge({
    challenge_id: 'passkey-challenge',
    method: 'passkey',
    suggested_method: 'passkey',
    alternative_methods: [],
    webauthn_options: publicKeyOptions,
  });

  const challengeApi = async (page: Page, verifyRefused = false) => {
    const bodies: Array<{ path: string; body: Body }> = [];
    await page.route('**/v2/auth/2fa/**', async (route: Route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({
          status: 204,
          headers: { ...corsHeaders, 'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
        });
        return;
      }
      const path = new URL(request.url()).pathname;
      bodies.push({ path, body: request.postDataJSON() as Body });
      if (path === factorPaths.challenge) {
        await route.fulfill({ headers: corsHeaders, json: passkeyChallenge });
        return;
      }
      if (path === factorPaths.passkey) {
        await route.fulfill(
          verifyRefused
            ? {
                status: 401,
                headers: corsHeaders,
                json: errorBody('error.api.request.2fa_code.invalid', 'Passkey not accepted', 401, path),
              }
            : { headers: corsHeaders, json: tokens() },
        );
        return;
      }
      await route.fulfill({ status: 501, headers: corsHeaders, json: { error: 'Not mocked' } });
    });
    return bodies;
  };

  test('Use Passkey runs the browser ceremony and verifies its answer', async ({ page }) => {
    await stubPasskey(page);
    const bodies = await challengeApi(page);
    await page.goto(`${appOrigin}/two-factor-challenge?rpid=login.example.com`);

    await page.getByRole('button', { name: 'Use Passkey', exact: true }).click();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();

    expect(await passkeyPrompts(page)).toBe(1);
    expect(bodies.map(({ path }) => path)).toEqual([factorPaths.challenge, factorPaths.passkey]);
    expect(bodies[0]?.body).toMatchObject({ first_factor_method: 'password', relying_party_id: 'login.example.com' });
    expect(bodies[1]?.body).toMatchObject({ challenge_id: 'passkey-challenge', method: 'passkey' });
    expect(JSON.parse(bodies[1]?.body.response as string)).toMatchObject(expectedAssertion);
  });

  test('a passkey the server refuses shows its error under the button, which works again', async ({ page }) => {
    await stubPasskey(page);
    const bodies = await challengeApi(page, true);
    await page.goto(`${appOrigin}/two-factor-challenge`);

    const button = page.getByRole('button', { name: 'Use Passkey', exact: true });
    await button.click();

    await expect(page.locator('.pf-otp-error')).toBeVisible();
    await expect(page.locator('.pf-otp-error')).not.toBeEmpty();
    await expect(button).toBeEnabled();
    await expect(button).toHaveAccessibleDescription((await page.locator('.pf-otp-error').textContent()) ?? '');
    await expect(page.getByText('Signed in', { exact: true })).toHaveCount(0);
    expect(bodies.map(({ path }) => path)).toEqual([factorPaths.challenge, factorPaths.passkey]);
  });

  test('a closed passkey prompt sends nothing to verify, and no relying party goes without one', async ({ page }) => {
    await stubPasskey(page, true);
    const bodies = await challengeApi(page);
    await page.goto(`${appOrigin}/two-factor-challenge`);

    await page.getByRole('button', { name: 'Use Passkey', exact: true }).click();
    await expect.poll(() => passkeyPrompts(page)).toBe(1);
    await expect(page.getByRole('button', { name: 'Use Passkey', exact: true })).toBeEnabled();

    expect(bodies.map(({ path }) => path)).toEqual([factorPaths.challenge]);
    expect(bodies[0]?.body).not.toHaveProperty('relying_party_id');
  });
});

test.describe('enrolment screens name the account', () => {
  const hint = 'Signing in as h***@example.com';

  for (const initial of ['email_link', 'direct'] as const) {
    test(`the ${initial} setup names the masked account from the state read`, async ({ page }) => {
      await runtime(page, initial);
      await onState(page, (route) => respond(route, ok({ enrollment: initial, account_hint: 'h***@example.com' })));
      await land(page, initial);

      await expect(page.getByText(hint, { exact: true })).toBeVisible();
      if (initial === 'direct') {
        await begin(page);
        await expect(page.getByText(hint, { exact: true })).toBeVisible();
      }
    });
  }

  test('no account line when the state read sends no hint', async ({ page }) => {
    await runtime(page, 'email_link');
    await land(page, 'email_link');

    await expect(screen(page, 'email-link')).toBeVisible();
    await expect(page.getByText(/Signing in as/)).toHaveCount(0);
  });
});
