import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { jwt } from './email-verification.helpers';
import { chooseRecoveryMethod, corsHeaders, factorChallenge, factorPaths, onFactorPost, screen } from './enrollment-contract.helpers';
import { completedData, confirmData, endpoint, finish, ok, paths, runtime, showCodes } from './enrollment-runtime.helpers';
import { address, app as hostedApp, factor as hostedFactor, mockHosted, verifyFactor } from './hosted-page.helpers';
import { appOrigin, OTP } from './passwordless-approval.helpers';
import { factorBoundary, mockRoute } from './push-runtime.helpers';
import { callback, expectAtRelyingParty, mockHostedParent } from './two-factor-parent.helpers';
import { publicKeyOptions, stubPasskey } from './two-factor-passkey.helpers';

// An emailed link opens a page whose address does not name the OIDC parent. The server still answers the second factor for
// it, with no tokens: a redirect or a form post to the relying party.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const fields = { code: 'rp-code', state: 'rp-state' };
const redirect = `${callback}?${new URLSearchParams(fields)}`;
const answers = { redirect_url: { redirect_url: redirect }, form_post: { form_post: { action: callback, fields } } };
const linkParams = { app_id: 'test_app_id', challenge_id: 'row-1', otp: OTP };
const code = (page: Page) => page.getByRole('textbox', { name: 'Verification code', exact: true });

type Factor = {
  path: string;
  challenge?: Record<string, unknown>;
  /** The app of the test page that has this factor. */
  app?: 'web' | 'push';
  answer: (page: Page) => Promise<void>;
};

const sentCode = (method: string): Factor => ({
  path: factorPaths.passkey,
  challenge: { method, suggested_method: method, code_sent_to: 'j***@e***.com', expires_in_minutes: 5 },
  answer: (page) => code(page).pressSequentially('123456'),
});

const factors: Record<string, Factor> = {
  'an authenticator code': { path: factorPaths.totp, answer: (page) => code(page).pressSequentially('123456') },
  'an emailed code': sentCode('email_otp'),
  'a texted code': sentCode('sms_otp'),
  'a passkey': {
    path: factorPaths.passkey,
    challenge: { method: 'passkey', suggested_method: 'passkey', webauthn_options: publicKeyOptions },
    answer: (page) => page.getByRole('button', { name: 'Use your passkey', exact: true }).click(),
  },
  'a push approval': {
    path: factorPaths.passkey,
    challenge: { method: 'push_webpush', suggested_method: 'push_webpush', number_match: '482190', expires_in_seconds: 118 },
    app: 'push',
    // The other browser approves: nothing to do here.
    answer: async () => {},
  },
  'a recovery code': {
    path: factorPaths.recovery,
    answer: async (page) => {
      await chooseRecoveryMethod(page);
      await page.getByRole('textbox', { name: 'Recovery Code', exact: true }).fill('ABCD-EFGH-IJKL');
      await page.getByRole('button', { name: 'Verify', exact: true }).click();
    },
  },
};

const owesFactor = (page: Page, tfaToken: string) =>
  page.route('**/auth/passwordless/complete', (route) =>
    route.fulfill({
      headers: corsHeaders,
      json: { requires_2fa: true, tfa_token: tfaToken, challenge_id: 'enrollment-contract-factor', totp_digits: 6 },
    }),
  );

/** Opens an emailed link whose sign-in owes this factor, which the server answers with `answer`. */
const openLink = async (page: Page, { path, challenge = {}, app = 'web' }: Factor, answer: object) => {
  const tfaToken = await factorBoundary(page);
  await stubPasskey(page);
  const landings = await mockHostedParent(page);
  await owesFactor(page, tfaToken);
  await onFactorPost(page, factorPaths.challenge, (route) =>
    route.fulfill({ headers: corsHeaders, json: factorChallenge({ totp_digits: 6, ...challenge }) }),
  );
  await mockRoute(page, '/v2/auth/2fa/push/status', 'POST', () => ({ json: { status: 'approved' } }));
  const sent: unknown[] = [];
  await onFactorPost(page, path, async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ headers: corsHeaders, json: answer });
  });
  await page.goto(`${appOrigin}/${app}/verify-challenge-otp?${new URLSearchParams(linkParams)}`);
  await expect(page).toHaveURL((url) => url.pathname === `/${app}/two-factor-verify` && !url.searchParams.has('parent_challenge_id'));
  return { sent, landings };
};

for (const [name, factor] of Object.entries(factors)) {
  test(`${name} after an emailed link, answered with redirect_url, goes to the relying party`, async ({ page }) => {
    const { sent, landings } = await openLink(page, factor, answers.redirect_url);
    await factor.answer(page);

    await expectAtRelyingParty(page, landings);
    expect(landings[0]).toMatchObject({ method: 'GET', url: redirect });
    expect(sent).toHaveLength(1);
  });

  test(`${name} after an emailed link, answered with form_post, posts the fields to the relying party`, async ({ page }) => {
    const { sent, landings } = await openLink(page, factor, answers.form_post);
    await factor.answer(page);

    await expectAtRelyingParty(page, landings);
    expect(landings[0]).toMatchObject({ method: 'POST', url: callback });
    expect(Object.fromEntries(new URLSearchParams(landings[0]?.body ?? ''))).toEqual(fields);
    expect(sent).toHaveLength(1);
  });
}

test('an answer with an unsafe address after an emailed link shows an error, and not "signed in"', async ({ page }) => {
  const factor = factors['an authenticator code'] as Factor;
  const { landings } = await openLink(page, factor, { redirect_url: 'javascript:alert(1)' });
  await factor.answer(page);

  await expect(screen(page, 'ended')).toContainText("We couldn't continue this authentication request.");
  expect(landings).toEqual([]);
});

for (const [mode, answer] of Object.entries(answers)) {
  const method = mode === 'form_post' ? 'POST' : 'GET';

  test(`on the hosted login, a code after an emailed link, answered with ${mode}, goes to the relying party`, async ({ page }) => {
    await mockHosted(page);
    const landings = await mockHostedParent(page);
    await page.route('**/auth/passwordless/complete', (route) => route.fulfill({ json: hostedFactor }));
    await page.route(`**${factorPaths.totp}`, (route) => route.fulfill({ json: answer }));
    await page.goto(address('/verify-challenge-otp', { ...linkParams, app_id: hostedApp }));
    await verifyFactor(page);

    await expectAtRelyingParty(page, landings);
    expect(landings[0]?.method).toBe(method);
  });

  for (const [server, confirmed] of [
    ['finishes the sign-in with the setup', { ...completedData, ...answer }],
    ['asks for the code once more', confirmData],
  ] as const) {
    test(`a first setup after an emailed link, on a server that ${server}, answered with ${mode}, goes to the relying party`, async ({
      page,
    }) => {
      await runtime(page, 'direct');
      const landings = await mockHostedParent(page);
      await owesFactor(page, jwt({ type: 'tfa', challenge_id: 'enrollment-contract-factor' }));
      await endpoint(page, paths.confirm, [ok(confirmed)]);
      await endpoint(page, paths.verify, [ok(answer)]);
      await page.goto(`${appOrigin}/web/verify-challenge-otp?${new URLSearchParams(linkParams)}`);
      await showCodes(page);
      expect(landings).toEqual([]);
      await finish(page);

      await expectAtRelyingParty(page, landings);
      expect(landings[0]?.method).toBe(method);
    });
  }
}
