import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { expectSignedIn, jwt, tokens } from './email-verification.helpers';
import {
  appOrigin,
  corsHeaders,
  factorChallenge,
  factorPaths,
  installEnrollmentBoundary,
  onFactorPost,
  onState,
  screen,
  signInToFactor,
} from './enrollment-contract.helpers';
import { failure, ok, recoveryCodes, type Reply, respond } from './enrollment-runtime.helpers';
import { answerTypedCodes, OTP, setupPasswordless } from './passwordless-approval.helpers';

// After a refused code the person types the next one over it, with no click and no clearing: it is one more attempt.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const wrongCode = '123450';
const wrong = failure('error.api.request.2fa_code.invalid', 401);

type Form = {
  field: Locator;
  error: Locator;
  /** The codes the server got, in order. */
  sent: () => unknown[];
  /** The flow went on after the right code. */
  goesOn: () => Promise<void>;
};

/** Takes the right code and refuses every other one. Returns the codes sent, read from `key` of the body. */
const checkCodes = async (page: Page, path: string, key: string, right: Reply) => {
  const codes: unknown[] = [];
  await onFactorPost(page, path, async (route) => {
    const code = (route.request().postDataJSON() as Record<string, unknown>)[key];
    codes.push(code);
    await respond(route, code === OTP ? right : wrong);
  });
  return codes;
};

const signInField = (page: Page) => page.getByRole('textbox', { name: 'Verification code', exact: true });

const secondFactor = async (page: Page, id: 'verify' | 'sent-code', challenge: Record<string, unknown>, path: string, key: string) => {
  const answer = tokens();
  await installEnrollmentBoundary(page);
  await onState(page, (route) => respond(route, ok({ enrollment: 'verify' })));
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(factorChallenge(challenge))));
  const codes = await checkCodes(page, path, key, ok(answer));
  await signInToFactor(page);
  return {
    field: signInField(page),
    error: screen(page, id).getByRole('alert'),
    sent: () => codes,
    goesOn: () => expectSignedIn(page, answer),
  };
};

/** The app's own page with the challenge form. */
const openChallenge = async (page: Page, method: string) => {
  await onFactorPost(page, factorPaths.challenge, (route) =>
    respond(route, ok({ challenge_id: 'challenge', method, alternative_methods: [] })),
  );
  const codes = await checkCodes(
    page,
    factorPaths.passkey,
    'response',
    ok({
      access_token: jwt({ type: 'access', aud: ['test_app_id'] }),
      refresh_token: jwt({ type: 'refresh', aud: ['test_app_id'] }),
    }),
  );
  await page.goto(`${appOrigin}/two-factor-challenge`);
  return codes;
};

const forms: Record<string, (page: Page) => Promise<Form>> = {
  'authenticator code': (page) => secondFactor(page, 'verify', { totp_digits: 6 }, factorPaths.totp, 'code'),

  'sent code': (page) =>
    secondFactor(
      page,
      'sent-code',
      { method: 'email_otp', suggested_method: 'email_otp', code_sent_to: 'j***@e***.com', expires_in_minutes: 5 },
      factorPaths.passkey,
      'response',
    ),

  'code for recovery codes': async (page) => {
    await page.addInitScript(
      ([access, refresh, id]) => {
        window.localStorage.setItem('access', access);
        window.localStorage.setItem('refresh', refresh);
        window.localStorage.setItem('id_token', id);
      },
      [
        jwt({ type: 'access', aud: ['test_app_id'], email: 'user@example.com' }),
        jwt({ type: 'refresh' }),
        jwt({ type: 'id_token', email: 'user@example.com' }),
      ] as const,
    );
    const reads: Record<string, unknown> = {
      '/user/2fa/status': { enabled: true, policy: 'optional', recovery_codes_remaining: 8 },
      '/v2/user/2fa/methods': {
        registered_methods: [
          { method: 'email_otp', code_sent_to_hint: 'u***@example.com', recommended: true, requires_prepare: true },
        ],
      },
    };
    await page.route('**/user/2fa/**', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({
          status: 204,
          headers: { ...corsHeaders, 'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
        });
        return;
      }
      await respond(route, ok(reads[new URL(request.url()).pathname]));
    });
    await onFactorPost(page, '/v2/user/2fa/setup/start', (route) =>
      respond(route, ok({ setup_id: 'setup-1', method: 'recovery_codes', code_sent_to: 'u***@example.com' })),
    );
    const codes = await checkCodes(
      page,
      '/v2/user/2fa/setup/complete',
      'code',
      ok({ confirmed: true, recovery_codes: recoveryCodes }),
    );
    await page.goto(`${appOrigin}/account`);
    await page.getByRole('button', { name: 'Get recovery codes', exact: true }).click();
    const form = screen(page, 'recovery-by-code');
    return {
      field: form.getByRole('textbox', { name: 'Verification code' }),
      error: form.getByRole('alert'),
      sent: () => codes,
      goesOn: () => expect(screen(page, 'recovery-codes').getByRole('listitem')).toHaveText(recoveryCodes),
    };
  },

  'emailed sign-in code': async (page) => {
    await setupPasswordless(page, { pkce: false, magic: false });
    const completes = await answerTypedCodes(page, tokens());
    const search = new URLSearchParams({
      type: 'passwordless',
      challenge_type: 'otp',
      challenge_id: 'row',
      email: 'mailbox@example.com',
    });
    await page.goto(`${appOrigin}/web/verify-challenge-otp?${search}`);
    return {
      field: signInField(page),
      error: page.getByRole('alert'),
      sent: () => completes.map((body) => body.otp),
      // No form opened this screen, so the sign-in ends on it.
      goesOn: () => expect(page.getByRole('heading', { name: "You're signed in", exact: true })).toBeVisible(),
    };
  },

  'challenge form': async (page) => {
    const codes = await openChallenge(page, 'totp');
    return {
      field: page.getByRole('textbox', { name: 'Enter the verification code' }),
      error: page.getByText('Private translated server diagnostic', { exact: true }),
      sent: () => codes,
      goesOn: () => expect(page.getByText('Signed in', { exact: true })).toBeVisible(),
    };
  },
};

for (const [name, open] of Object.entries(forms)) {
  test(`${name}: the right code typed after a refused one is one more attempt`, async ({ page }) => {
    const { field, error, sent, goesOn } = await open(page);
    await expect(field).toBeFocused();
    // The keyboard, not the field: typing into the field would focus it itself.
    await page.keyboard.type(wrongCode, { delay: 120 });

    await expect(error).toBeVisible();
    await expect(field).toBeFocused();
    // Soft: the attempts below are checked also when the refused code is still there.
    await expect.soft(field).toHaveValue('');
    await expect(error).toBeVisible();
    expect(sent()).toEqual([wrongCode]);

    await page.keyboard.type(OTP, { delay: 120 });

    await expect.poll(sent).toEqual([wrongCode, OTP]);
    await goesOn();
    expect(sent()).toEqual([wrongCode, OTP]);
  });
}

test('challenge form: a refused recovery code stays in its field', async ({ page }) => {
  const codes = await openChallenge(page, 'recovery_codes');
  const field = page.getByPlaceholder('Enter recovery code');
  await field.fill('wrong-code');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();

  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('wrong-code');
  expect(codes).toEqual(['wrong-code']);
});
