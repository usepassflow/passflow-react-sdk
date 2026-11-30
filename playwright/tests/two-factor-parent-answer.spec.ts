import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import {
  chooseRecoveryMethod, corsHeaders, factorChallenge, factorPaths, installEnrollmentBoundary, onFactorPost,
  onState, screen, signInToFactor,
} from './enrollment-contract.helpers';
import { errorBody } from './passwordless-approval.helpers';
import { expectedAssertion, publicKeyOptions, stubPasskey } from './two-factor-passkey.helpers';

// A sign-in under an OIDC parent finishes its second factor with no tokens: the verify answer names where the browser
// goes next, a redirect or a form post to the relying party.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const parent = 'parent-2fa';
const callback = 'https://rp.example.test/callback';

type Landing = { method: string; url: string; body: string | null };

const underParent = async (page: Page, path: typeof factorPaths.totp | typeof factorPaths.recovery | typeof factorPaths.passkey, answer: unknown) => {
  const usingPasskey = path === factorPaths.passkey;
  await installEnrollmentBoundary(page);
  if (usingPasskey) {
    await stubPasskey(page);
    await onFactorPost(page, factorPaths.challenge, (route) => route.fulfill({
      headers: corsHeaders,
      json: factorChallenge({ method: 'passkey', suggested_method: 'passkey', webauthn_options: publicKeyOptions }),
    }));
  }
  await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', totp_digits: 6 } }));
  await page.route('**/oidc/requests/**', (route) =>
    route.fulfill({ headers: corsHeaders, json: { request_id: parent, redirect_uri: callback, state: 'rp-state' } }),
  );
  await page.route('**/auth/session/exchange', (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: corsHeaders })
      : route.fulfill({
          status: 401,
          headers: corsHeaders,
          json: errorBody('error.session.none', 'No hosted session', 401, '/auth/session/exchange'),
        }),
  );
  const factorBodies: Array<Record<string, unknown>> = [];
  await onFactorPost(page, path, async (route) => {
    factorBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ headers: corsHeaders, json: answer });
  });
  const landings: Landing[] = [];
  await page.route(`${callback}**`, async (route) => {
    landings.push({ method: route.request().method(), url: route.request().url(), body: route.request().postData() });
    await route.fulfill({ contentType: 'text/html', body: '<h1>Relying party</h1>' });
  });
  await signInToFactor(page, `?parent_challenge_id=${parent}`);
  await expect(screen(page, usingPasskey ? 'passkey' : 'verify')).toBeVisible();
  return { factorBodies, landings };
};

const expectAtRelyingParty = async (page: Page, landings: Landing[]) => {
  await expect(page.getByRole('heading', { name: 'Relying party' })).toBeVisible();
  await expect(page).toHaveURL((url) => url.origin + url.pathname === callback);
  expect(landings).toHaveLength(1);
};

test('a code answered with redirect_url goes to the relying party', async ({ page }) => {
  const { factorBodies, landings } = await underParent(page, '/auth/2fa/verify', {
    redirect_url: `${callback}?code=rp-code&state=rp-state`,
  });
  await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');

  await expectAtRelyingParty(page, landings);
  expect(factorBodies[0]).toMatchObject({ parent_challenge_id: parent });
  expect(landings[0]).toMatchObject({ method: 'GET', url: `${callback}?code=rp-code&state=rp-state` });
});

test('a code answered with form_post posts the fields to the relying party', async ({ page }) => {
  const { landings } = await underParent(page, '/auth/2fa/verify', {
    form_post: { action: callback, fields: { code: 'rp-code', state: 'rp-state' } },
  });
  await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');

  await expectAtRelyingParty(page, landings);
  expect(landings[0]?.method).toBe('POST');
  expect(new URLSearchParams(landings[0]?.body ?? '')).toEqual(new URLSearchParams({ code: 'rp-code', state: 'rp-state' }));
});

test('a recovery code answered with redirect_url goes to the relying party', async ({ page }) => {
  const { factorBodies, landings } = await underParent(page, '/auth/2fa/recovery', {
    redirect_url: `${callback}?code=rp-code&state=rp-state`,
  });
  await chooseRecoveryMethod(page);
  await page.getByRole('textbox', { name: 'Recovery Code', exact: true }).fill('ABCD-EFGH-IJKL');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();

  await expectAtRelyingParty(page, landings);
  expect(factorBodies[0]).toMatchObject({ parent_challenge_id: parent });
});

for (const mode of ['redirect_url', 'form_post'] as const) {
  test(`REQ-13 a passkey answered with ${mode} reaches the relying party once`, async ({ page }) => {
    const fields = { code: 'rp-code', state: 'rp-state' };
    const redirect = `${callback}?${new URLSearchParams(fields)}`;
    const { factorBodies, landings } = await underParent(page, factorPaths.passkey, mode === 'redirect_url'
      ? { redirect_url: redirect }
      : { form_post: { action: callback, fields } });
    await page.getByRole('button', { name: 'Use your passkey', exact: true }).click();

    await expectAtRelyingParty(page, landings);
    expect(factorBodies).toHaveLength(1);
    expect(factorBodies[0]).toMatchObject({
      challenge_id: 'first-factor-challenge', method: 'passkey', parent_challenge_id: parent,
      response: expect.any(String),
    });
    expect(JSON.parse(factorBodies[0]?.response as string)).toMatchObject(expectedAssertion);
    if (mode === 'redirect_url') {
      expect(landings[0]).toMatchObject({ method: 'GET', url: redirect });
    } else {
      expect(landings[0]).toMatchObject({ method: 'POST', url: callback });
      expect(Object.fromEntries(new URLSearchParams(landings[0]?.body ?? ''))).toEqual(fields);
    }
  });
}
