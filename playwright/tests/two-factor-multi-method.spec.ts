import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { expectSignedIn, tokens } from './email-verification.helpers';
import {
  corsHeaders,
  factorChallenge,
  factorPaths,
  installEnrollmentBoundary,
  onFactorPost,
  onState,
  overCopy,
  rateCopy,
  screen,
  signInToFactor,
  statePath,
} from './enrollment-contract.helpers';
import { failure, genericCopy, ok, respond, wrongCopy } from './enrollment-runtime.helpers';
import { invitationRefusal, invited, signInWithoutInvitation } from './refused-invitation.helpers';
import { expectedAssertion, passkeyPrompts, publicKeyOptions, stubPasskey } from './two-factor-passkey.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const hint = 'h***@example.com';
const passkeyNotUsed = "The passkey wasn't used. Try again or use another way.";
const passkeyRejected = "The passkey didn't work. Try again or use another way.";
const switchLimited = 'Too many changes of method. This one still works, or try another way later.';
// REQ-3: Web Push is usable even when this browser has no WebAuthn support.
const unsupported = ['push_fcm'];
const useAnotherWay = (page: Page) => page.getByRole('button', { name: 'Use another way', exact: true });
const options = (page: Page) => page.getByRole('list', { name: 'Other ways to sign in' });
const totp = (page: Page) => page.getByRole('textbox', { name: 'Verification code', exact: true });
const recovery = (page: Page) => page.getByRole('textbox', { name: 'Recovery Code', exact: true });
const passkey = (page: Page) => page.getByRole('button', { name: 'Use your passkey', exact: true });

const answer = (method: string, fields: Record<string, unknown> = {}) =>
  factorChallenge({
    method,
    suggested_method: method,
    account_hint: hint,
    totp_digits: 6,
    alternative_methods: method === 'totp' ? ['recovery_codes'] : ['totp'],
    ...(method === 'passkey' ? { webauthn_options: publicKeyOptions } : {}),
    ...fields,
  });

type Method = 'totp' | 'passkey' | 'recovery_codes';
const controls = { totp, passkey, recovery_codes: recovery };

async function enrollment(page: Page) {
  await installEnrollmentBoundary(page);
  await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', totp_digits: 6 } }));
}

async function challenge(page: Page, body: Record<string, unknown>) {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(body)));
}

function recordPosts(page: Page, path: string, reply: (route: Route, index: number) => Promise<void>) {
  const bodies: Record<string, unknown>[] = [];
  return onFactorPost(page, path, async (route) => {
    const index = bodies.push(route.request().postDataJSON() as Record<string, unknown>) - 1;
    await reply(route, index);
  }).then(() => bodies);
}

for (const method of ['totp', 'passkey', 'recovery_codes'] as const) {
  test(`opens on ${method} with the challenge hint and no automatic prompt`, async ({ page }) => {
    if (method === 'passkey') await stubPasskey(page);
    await challenge(page, answer(method));
    let releaseEnrollment!: () => void;
    const enrollmentAnswer = new Promise<void>((resolve) => {
      releaseEnrollment = resolve;
    });
    await onState(page, async (route) => {
      await enrollmentAnswer;
      await route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify' } });
    });
    const challengeBodies: unknown[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === factorPaths.challenge && request.method() === 'POST') {
        challengeBodies.push(request.postDataJSON());
      }
    });
    const reading = page.waitForRequest(
      (request) => new URL(request.url()).pathname === statePath && request.method() === 'GET',
    );

    try {
      await signInToFactor(page);
      await reading;
      await expect(page.getByRole('status')).toContainText('Checking your sign-in');
      expect(challengeBodies).toEqual([]);
    } finally {
      releaseEnrollment();
    }

    await expect(controls[method](page)).toBeVisible();
    await expect(page.getByText(`Signing in as ${hint}`, { exact: true })).toBeVisible();
    // The demo passes no relying party: the flow sends the page's host, as the first factor's passkey does.
    expect(challengeBodies).toEqual([{ relying_party_id: 'localhost' }]);
    if (method === 'passkey') expect(await passkeyPrompts(page)).toBe(0);
  });
}

for (const webAuthn of [true, false]) {
  test(`orders only usable alternatives (WebAuthn ${webAuthn ? 'available' : 'unavailable'})`, async ({ page }) => {
    if (!webAuthn) await page.addInitScript(() => Object.defineProperty(window, 'PublicKeyCredential', { value: undefined }));
    await challenge(
      page,
      answer('totp', {
        suggested_method: 'passkey',
        alternative_methods: ['recovery_codes', 'email_otp', 'sms_otp', ...unsupported, 'push_webpush', 'totp', 'passkey'],
      }),
    );
    await signInToFactor(page);
    await expect(page.getByText("Can't use this method?")).toBeVisible();
    await useAnotherWay(page).click();

    await expect(options(page).getByRole('button')).toHaveText(
      webAuthn
        ? [/^Passkey/i, /^Recovery code/i, /^Email code/i, /^Text message code/i, /^Approve on another browser/i]
        : [/^Recovery code/i, /^Email code/i, /^Text message code/i, /^Approve on another browser/i],
    );
  });
}

test('hides another way when no alternative is usable', async ({ page }) => {
  await challenge(page, answer('totp', { alternative_methods: unsupported }));
  await signInToFactor(page);
  await expect(totp(page)).toBeVisible();
  await expect(useAnotherWay(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Use recovery code', exact: true })).toHaveCount(0);
});

for (const prior of ['partial code', 'wrong-code alert'] as const) {
  test(`switching challenges clears the previous ${prior}`, async ({ page }) => {
    await challenge(page, answer('totp', { alternative_methods: ['passkey'] }));
    await onFactorPost(page, factorPaths.totp, (route) => respond(route, failure('error.api.request.2fa_code.invalid', 401)));
    const switches = await recordPosts(page, factorPaths.alternative, (route, index) =>
      respond(
        route,
        ok(
          index === 0
            ? answer('passkey', {
                challenge_id: 'second-challenge',
                suggested_method: 'totp',
                account_hint: 's***@example.com',
              })
            : answer('totp', { challenge_id: 'third-challenge' }),
        ),
      ),
    );
    await signInToFactor(page);
    if (prior === 'wrong-code alert') {
      await totp(page).pressSequentially('123456');
      await expect(page.getByText(wrongCopy, { exact: true })).toBeVisible();
    } else {
      await totp(page).pressSequentially('123');
      await expect(totp(page)).toHaveValue('123');
    }

    await useAnotherWay(page).click();
    await options(page)
      .getByRole('button', { name: /^Passkey/i })
      .click();
    await expect(passkey(page)).toBeVisible();
    await expect(page.getByText('Signing in as s***@example.com', { exact: true })).toBeVisible();
    await expect(page.getByText(wrongCopy, { exact: true })).toHaveCount(0);
    await useAnotherWay(page).click();
    await options(page)
      .getByRole('button', { name: /^Authenticator app/i })
      .click();

    await expect(totp(page)).toHaveValue('');
    await expect(page.getByText(wrongCopy, { exact: true })).toHaveCount(0);
    expect(switches).toEqual([
      { challenge_id: 'first-factor-challenge', method: 'passkey', relying_party_id: 'localhost' },
      { challenge_id: 'second-challenge', method: 'totp', relying_party_id: 'localhost' },
    ]);
  });
}

test('focus follows the screen: the list, the method picked, and Back', async ({ page }) => {
  await challenge(page, answer('totp', { alternative_methods: ['passkey', 'recovery_codes'] }));
  await recordPosts(page, factorPaths.alternative, (route, index) =>
    respond(
      route,
      ok(
        answer(index === 0 ? 'passkey' : 'recovery_codes', {
          challenge_id: `switched-${index}`,
          alternative_methods: ['totp', 'passkey', 'recovery_codes'],
        }),
      ),
    ),
  );
  await signInToFactor(page);
  await useAnotherWay(page).click();
  await expect(options(page).getByRole('button').first()).toBeFocused();
  await options(page)
    .getByRole('button', { name: /^Passkey/i })
    .click();
  await expect(passkey(page)).toBeFocused();
  await useAnotherWay(page).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(passkey(page)).toBeFocused();
  await useAnotherWay(page).click();
  await options(page)
    .getByRole('button', { name: /^Recovery code/i })
    .click();
  await expect(recovery(page)).toBeFocused();
});

for (const trust of [false, true]) {
  test(`verifies a passkey with ${trust ? 'legacy string options and trust' : 'object options and no trust'}`, async ({
    page,
  }) => {
    await stubPasskey(page);
    const tokenAnswer = tokens();
    await challenge(
      page,
      answer('passkey', {
        device_trust_available: true,
        webauthn_options: trust ? JSON.stringify({ ...publicKeyOptions, expires: '2030-01-01T00:00:00Z' }) : publicKeyOptions,
      }),
    );
    const verified = await recordPosts(page, factorPaths.passkey, (route) => respond(route, ok(tokenAnswer)));
    await signInToFactor(page);
    const trustOption = page.getByRole('switch', { name: 'Trust this device' });
    await expect(trustOption).not.toBeChecked();
    if (trust) await page.getByText('Trust this device', { exact: true }).click();
    await passkey(page).click();

    await expectSignedIn(page, tokenAnswer);
    expect(verified).toHaveLength(1);
    expect(verified[0]).toMatchObject({
      challenge_id: 'first-factor-challenge',
      method: 'passkey',
      response: expect.any(String),
    });
    expect(JSON.parse(verified[0]?.response as string)).toMatchObject(expectedAssertion);
    if (trust) expect(verified[0]).toHaveProperty('trust_device', true);
    else expect(verified[0]).not.toHaveProperty('trust_device');
  });
}

for (const cancelled of [true, false]) {
  test(`${cancelled ? 'cancelling' : 'rejecting'} a passkey leaves the passkey screen usable`, async ({ page }) => {
    await stubPasskey(page, cancelled);
    await challenge(page, answer('passkey'));
    const verifyPaths: string[] = [factorPaths.totp, factorPaths.recovery, factorPaths.passkey];
    const submitted: string[] = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (request.method() === 'POST' && verifyPaths.includes(path)) submitted.push(path);
    });
    await onFactorPost(page, factorPaths.passkey, (route) => respond(route, failure('error.2fa.verify.fail.error', 401)));
    await signInToFactor(page);
    await passkey(page).click();

    await expect(page.getByRole('alert')).toHaveText(cancelled ? passkeyNotUsed : passkeyRejected);
    await expect(passkey(page)).toBeEnabled();
    await expect(useAnotherWay(page)).toBeEnabled();
    expect(await passkeyPrompts(page)).toBe(1);
    expect(submitted).toEqual(cancelled ? [] : [factorPaths.passkey]);
  });
}

const ended = [
  { status: 401, id: 'error.tfa.token.invalid', copy: overCopy },
  // An untyped 429: the typed send refusals have their own spec.
  { status: 429, id: 'error.too_many_requests', copy: rateCopy },
];

for (const { status, id, copy } of ended) {
  test(`challenge ${status} ends sign-in with the matching message`, async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, failure(id, status)));
    await signInToFactor(page);
    await expect(screen(page, 'ended')).toContainText(copy);
  });
}

test('no enabled method shows a terminal alert with a way back to sign in', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, failure('error.2fa.not_enabled', 400)));
  await signInToFactor(page);
  const terminal = screen(page, 'not-enabled');
  await expect(terminal).toBeVisible();
  await expect(terminal.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
  await terminal.getByRole('button', { name: 'Back to sign in', exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/web/signin');
});

test('Try again requests a new challenge after a generic challenge failure', async ({ page }) => {
  await enrollment(page);
  const attempts = await recordPosts(page, factorPaths.challenge, (route, index) =>
    respond(route, index === 0 ? failure('error.internal', 500) : ok(answer('totp'))),
  );
  await signInToFactor(page);
  const retry = screen(page, 'read-failed').getByRole('button', { name: 'Try again', exact: true });
  await expect(retry).toBeVisible();
  expect(attempts).toHaveLength(1);
  await retry.click();
  await expect(totp(page)).toBeVisible();
  expect(attempts).toHaveLength(2);
});

for (const usable of [true, false]) {
  test(`an unsupported current method opens ${usable ? 'the picker' : 'the unavailable screen'}`, async ({ page }) => {
    await challenge(page, answer('push_fcm', { alternative_methods: usable ? ['totp', 'push_webpush'] : unsupported }));
    await signInToFactor(page);
    if (usable) {
      await expect(screen(page, 'methods')).toBeVisible();
      await expect(options(page).getByRole('button')).toHaveText([/^Authenticator app/i, /^Approve on another browser/i]);
      await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0);
    } else {
      await expect(screen(page, 'unavailable')).toContainText(
        'None of your two-factor methods can be used here. Contact your administrator.',
      );
    }
  });
}

for (const status of [429, 401, 400]) {
  test(`switch ${status} ${status === 429 ? 'keeps the prior method usable' : status === 401 ? 'ends sign-in' : 'keeps the picker usable'}`, async ({
    page,
  }) => {
    await challenge(page, answer('totp'));
    const id = ended.find((error) => error.status === status)?.id ?? 'error.2fa.method.not_enabled';
    await onFactorPost(page, factorPaths.alternative, (route) => respond(route, failure(id, status)));
    const tokenAnswer = tokens();
    const verified = await recordPosts(page, factorPaths.totp, (route) => respond(route, ok(tokenAnswer)));
    await signInToFactor(page);
    await useAnotherWay(page).click();
    await options(page)
      .getByRole('button', { name: /^Recovery code/i })
      .click();

    if (status === 429) {
      await expect(screen(page, 'verify').getByRole('status')).toHaveText(switchLimited);
      await totp(page).pressSequentially('123456');
      await expectSignedIn(page, tokenAnswer);
      expect(verified).toMatchObject([{ code: '123456' }]);
    } else if (status === 401) {
      await expect(screen(page, 'ended')).toContainText(overCopy);
    } else {
      await expect(screen(page, 'methods').getByRole('alert')).toHaveText(genericCopy);
      await expect(options(page).getByRole('button', { name: /^Recovery code/i })).toBeEnabled();
    }
  });
}

for (const [method, path] of [
  ['totp', factorPaths.totp],
  ['recovery_codes', factorPaths.recovery],
  ['passkey', factorPaths.passkey],
] as const satisfies ReadonlyArray<readonly [Method, string]>) {
  test(`${method} verify 429 ends sign-in with rate-limit copy`, async ({ page }) => {
    if (method === 'passkey') await stubPasskey(page);
    await challenge(page, answer(method));
    await onFactorPost(page, path, (route) => respond(route, failure('error.2fa.rate_limit_exceeded', 429)));
    await signInToFactor(page);
    if (method === 'passkey') await passkey(page).click();
    else if (method === 'totp') await totp(page).pressSequentially('123456');
    else {
      await recovery(page).fill('ABCD-EFGH-IJKL');
      await page.getByRole('button', { name: 'Verify', exact: true }).click();
    }
    await expect(screen(page, 'ended')).toContainText(rateCopy);
  });

  test(`${method} with a refused invitation ends the sign-in, and the next one goes without it`, async ({ page }) => {
    if (method === 'passkey') await stubPasskey(page);
    await challenge(page, answer(method));
    await onFactorPost(page, path, (route) => respond(route, invitationRefusal));
    await signInToFactor(page, invited);
    if (method === 'passkey') await passkey(page).click();
    else if (method === 'totp') await totp(page).pressSequentially('123456');
    else {
      await recovery(page).fill('ABCD-EFGH-IJKL');
      await page.getByRole('button', { name: 'Verify', exact: true }).click();
    }
    await signInWithoutInvitation(page);
  });
}
