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
  screen,
  signInToFactor,
} from './enrollment-contract.helpers';
import { failure, ok, type Reply, respond } from './enrollment-runtime.helpers';
import { invitationRefusal, invited, leaveRefusedInvitation, signInWithoutInvitation } from './refused-invitation.helpers';

// Second factors the server emails or texts: where the code went, how long it holds, a resend, and the refusals.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const emailNote = 'We sent a code to j***@e***.com. It expires in 5 minutes.';
const textNote = 'We sent a code to ***-***-1234. It expires in 3 minutes.';
const quotaCopy = "You've reached this month's limit of text messages. Use another way to sign in, or try again next month.";
const wrongSentCopy = 'Wrong code. Check the code we sent and try again.';
const expiredCopy = 'This code no longer works. Send a new code.';

const code = (page: Page) => page.getByRole('textbox', { name: 'Verification code', exact: true });
const resend = (page: Page) => page.getByRole('button', { name: 'Send a new code' });
const useAnotherWay = (page: Page) => page.getByRole('button', { name: 'Use another way', exact: true });
const options = (page: Page) => page.getByRole('list', { name: 'Other ways to sign in' });

const boxes = (page: Page) => screen(page, 'sent-code').locator('.passflow-field-otp-slots .passflow-field-otp');
const verify = (page: Page) => page.getByRole('button', { name: 'Verify', exact: true });

const emailChallenge = (fields: Record<string, unknown> = {}) =>
  factorChallenge({
    method: 'email_otp',
    suggested_method: 'email_otp',
    alternative_methods: ['sms_otp', 'totp'],
    code_sent_to: 'j***@e***.com',
    expires_in_minutes: 5,
    ...fields,
  });

const textChallenge = (fields: Record<string, unknown> = {}) =>
  emailChallenge({ method: 'sms_otp', code_sent_to: '***-***-1234', expires_in_minutes: 3, ...fields });

const totpChallenge = () =>
  factorChallenge({ method: 'totp', suggested_method: 'totp', totp_digits: 6, alternative_methods: ['sms_otp', 'email_otp'] });

/** A send refusal, with the Retry-After a browser may read. */
const refusal = (id: string, retryAfter?: number): Reply & { retryAfter?: number } => ({
  ...failure(id, 429),
  retryAfter,
});

const reply = (route: Route, answer: Reply & { retryAfter?: number }) =>
  answer.retryAfter === undefined
    ? respond(route, answer)
    : route.fulfill({
        status: answer.status,
        json: answer.json,
        headers: { ...corsHeaders, 'retry-after': String(answer.retryAfter), 'access-control-expose-headers': 'Retry-After' },
      });

function recordPosts(page: Page, path: string, answer: (index: number) => Reply & { retryAfter?: number }) {
  const bodies: Record<string, unknown>[] = [];
  return onFactorPost(page, path, async (route) => {
    const index = bodies.push(route.request().postDataJSON() as Record<string, unknown>) - 1;
    await reply(route, answer(index));
  }).then(() => bodies);
}

async function enrollment(page: Page) {
  await installEnrollmentBoundary(page);
  await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify' } }));
}

test('an emailed code says where it went and how long it holds, and opening it sends nothing more', async ({ page }) => {
  await enrollment(page);
  const challenges = await recordPosts(page, factorPaths.challenge, () => ok(emailChallenge()));
  await signInToFactor(page);

  const form = screen(page, 'sent-code');
  await expect(form).toBeVisible();
  await expect(page.getByText('Enter the code we emailed you', { exact: true })).toBeVisible();
  await expect(form.getByText(emailNote, { exact: true })).toBeVisible();
  await expect(code(page)).toHaveAccessibleDescription(emailNote);
  // The resend counts down before it can be pressed.
  await expect(resend(page)).toHaveAttribute('aria-disabled', 'true');
  expect(challenges).toEqual([{ relying_party_id: 'localhost' }]);
});

test('a reload asks for the challenge again without resend', async ({ page }) => {
  await enrollment(page);
  const challenges = await recordPosts(page, factorPaths.challenge, () => ok(emailChallenge()));
  await signInToFactor(page);
  await expect(code(page)).toBeVisible();

  await page.reload();
  await expect(code(page)).toBeVisible();
  expect(challenges.length).toBeGreaterThanOrEqual(1);
  for (const body of challenges) expect(body).not.toHaveProperty('resend');
});

test('the code finishes the sign-in against the challenge', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge())));
  const answer = tokens();
  const verified = await recordPosts(page, factorPaths.passkey, () => ok(answer));
  await signInToFactor(page);
  await code(page).fill('123456');

  await expectSignedIn(page, answer);
  expect(verified).toEqual([{ challenge_id: 'first-factor-challenge', method: 'email_otp', response: '123456' }]);
});

for (const digits of [4, 5, 7, 8]) {
  test(`a code of ${digits} digits gets ${digits} boxes and submits on its last digit`, async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge({ code_digits: digits }))));
    const answer = tokens();
    const verified = await recordPosts(page, factorPaths.passkey, () => ok(answer));
    await signInToFactor(page);
    await expect(boxes(page)).toHaveCount(digits);

    const typed = '12345678'.slice(0, digits);
    await code(page).pressSequentially(typed.slice(0, -1));
    await expect(code(page)).toHaveValue(typed.slice(0, -1));
    await expect(verify(page)).toBeDisabled();
    expect(verified).toEqual([]);

    await code(page).pressSequentially(typed.slice(-1));
    await expectSignedIn(page, answer);
    expect(verified).toEqual([{ challenge_id: 'first-factor-challenge', method: 'email_otp', response: typed }]);
  });
}

test('a code length outside 4 to 8 counts as six', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(textChallenge({ code_digits: 9 }))));
  await signInToFactor(page);

  await expect(code(page)).toHaveAttribute('maxlength', '6');
  await expect(boxes(page)).toHaveCount(6);
});

for (const [id, copy, role] of [
  ['error.api.request.2fa_code.invalid', wrongSentCopy, 'alert'],
  ['error.otp.expired', expiredCopy, 'status'],
] as const) {
  test(`${id} keeps the code screen and says ${role === 'alert' ? 'the code is wrong' : 'to send a new code'}`, async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge())));
    await onFactorPost(page, factorPaths.passkey, (route) => respond(route, failure(id, 401)));
    await signInToFactor(page);
    await code(page).fill('123456');

    await expect(screen(page, 'sent-code').getByRole(role)).toHaveText(copy);
    await expect(code(page)).toBeEnabled();
    await expect(resend(page)).toBeVisible();
    await expect(screen(page, 'ended')).toHaveCount(0);
  });
}

test('an invitation refused once the code is sent ends the sign-in, and the next one goes without it', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge())));
  await onFactorPost(page, factorPaths.passkey, (route) => respond(route, invitationRefusal));
  await signInToFactor(page, invited);
  await code(page).fill('123456');

  await signInWithoutInvitation(page);
});

test('an invitation refused on the first code ends the sign-in, also when the answer names other methods', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) =>
    respond(route, {
      ...invitationRefusal,
      json: {
        ...(invitationRefusal.json as Record<string, unknown>),
        challenge_id: 'login-challenge',
        suggested_method: 'email_otp',
        alternative_methods: ['totp'],
      },
    }),
  );
  await signInToFactor(page, invited);

  await leaveRefusedInvitation(page);
});

test('an invitation refused on a switch to another method ends the sign-in', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(totpChallenge())));
  await onFactorPost(page, factorPaths.alternative, (route) => respond(route, invitationRefusal));
  await signInToFactor(page, invited);
  await useAnotherWay(page).click();
  await options(page).getByRole('button', { name: 'Email code' }).click();

  await leaveRefusedInvitation(page);
});

test.describe('resend', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  test('sends a new code through the alternative call with resend and clears the typed code', async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge())));
    const resends = await recordPosts(page, factorPaths.alternative, () =>
      ok(emailChallenge({ challenge_id: 'second-challenge' })),
    );
    const answer = tokens();
    const verified = await recordPosts(page, factorPaths.passkey, () => ok(answer));
    await signInToFactor(page);
    await code(page).pressSequentially('12');
    await expect(code(page)).toBeVisible();
    await page.clock.runFor(31_000);
    await expect(resend(page)).toHaveAttribute('aria-disabled', 'false');
    await resend(page).click();

    await expect(code(page)).toHaveValue('');
    // The countdown starts again for the new code.
    await expect(resend(page)).toHaveAttribute('aria-disabled', 'true');
    expect(resends).toEqual([{ challenge_id: 'first-factor-challenge', method: 'email_otp', resend: true, relying_party_id: 'localhost' }]);

    await code(page).fill('654321');
    await expectSignedIn(page, answer);
    expect(verified).toMatchObject([{ challenge_id: 'second-challenge', method: 'email_otp', response: '654321' }]);
  });

  test('a resent code of another length changes the boxes and the last digit', async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge({ code_digits: 8 }))));
    await recordPosts(page, factorPaths.alternative, () =>
      ok(emailChallenge({ challenge_id: 'second-challenge', code_digits: 4 })),
    );
    const answer = tokens();
    const verified = await recordPosts(page, factorPaths.passkey, () => ok(answer));
    await signInToFactor(page);
    await expect(boxes(page)).toHaveCount(8);
    await code(page).pressSequentially('1234');
    await page.clock.runFor(31_000);
    await resend(page).click();

    await expect(boxes(page)).toHaveCount(4);
    await expect(code(page)).toHaveValue('');
    await code(page).pressSequentially('6543');
    await expectSignedIn(page, answer);
    expect(verified).toEqual([{ challenge_id: 'second-challenge', method: 'email_otp', response: '6543' }]);
  });

  test('a send-limited resend says when to try again, and the code the user has still works', async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge())));
    await recordPosts(page, factorPaths.alternative, () => refusal('error.2fa.rate_limit_exceeded', 90));
    const answer = tokens();
    const verified = await recordPosts(page, factorPaths.passkey, () => ok(answer));
    await signInToFactor(page);
    await expect(code(page)).toBeVisible();
    await page.clock.runFor(31_000);
    await resend(page).click();

    await expect(screen(page, 'sent-code').getByRole('status')).toHaveText(
      'Too many codes were sent. Try again in 90 seconds.',
    );
    await code(page).fill('123456');
    await expectSignedIn(page, answer);
    expect(verified).toMatchObject([{ challenge_id: 'first-factor-challenge' }]);
  });

  test('a send-limited resend counts down from Retry-After, not from the usual 30 seconds', async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge())));
    const resends = await recordPosts(page, factorPaths.alternative, () => refusal('error.2fa.rate_limit_exceeded', 600));
    await signInToFactor(page);
    await expect(code(page)).toBeVisible();
    await page.clock.runFor(31_000);
    await resend(page).click();

    await expect(screen(page, 'sent-code').getByRole('status')).toHaveText('Too many codes were sent. Try again in 10 minutes.');
    await expect(resend(page)).toContainText('(10:00)');
    // Past the usual 30 seconds the resend still waits, counting down from the server's ten minutes.
    await page.clock.runFor(31_000);
    await expect(resend(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(resend(page)).toContainText(/\(9:\d\d\)/);
    // And it frees up once the server's wait is over.
    await page.clock.runFor(570_000);
    await expect(resend(page)).toHaveAttribute('aria-disabled', 'false');
    await expect(resend(page)).not.toContainText('(');
    expect(resends).toHaveLength(1);
  });

  test('an invitation refused on a resend ends the sign-in', async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge())));
    await onFactorPost(page, factorPaths.alternative, (route) => respond(route, invitationRefusal));
    await signInToFactor(page, invited);
    await expect(code(page)).toBeVisible();
    await page.clock.runFor(31_000);
    await resend(page).click();

    await leaveRefusedInvitation(page);
  });

  test('a resend the text quota refused says so and keeps another way open', async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(textChallenge())));
    await recordPosts(page, factorPaths.alternative, () => refusal('error.2fa.sms.quota.exceeded'));
    await signInToFactor(page);
    await expect(page.getByText(textNote, { exact: true })).toBeVisible();
    await expect(code(page)).toBeVisible();
    await page.clock.runFor(31_000);
    await resend(page).click();

    await expect(screen(page, 'sent-code').getByRole('status')).toHaveText(quotaCopy);
    await expect(useAnotherWay(page)).toBeEnabled();
    await expect(code(page)).toBeEnabled();
  });

  test('after the text quota refused a resend, no resend is offered for that code, even once the user types', async ({
    page,
  }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(textChallenge())));
    const resends = await recordPosts(page, factorPaths.alternative, () => refusal('error.2fa.sms.quota.exceeded'));
    await signInToFactor(page);
    await expect(code(page)).toBeVisible();
    await page.clock.runFor(31_000);
    await resend(page).click();

    await expect(screen(page, 'sent-code').getByRole('status')).toHaveText(quotaCopy);
    await expect(resend(page)).toHaveCount(0);
    // Typing clears the notice; the quota is still spent, so the resend stays away.
    await code(page).pressSequentially('12');
    await page.clock.runFor(31_000);
    await expect(resend(page)).toHaveCount(0);
    await expect(useAnotherWay(page)).toBeEnabled();
    expect(resends).toHaveLength(1);
  });

  test('a code that expires after the text quota refused a resend points to another way, not to a hidden resend', async ({
    page,
  }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(textChallenge())));
    await recordPosts(page, factorPaths.alternative, () => refusal('error.2fa.sms.quota.exceeded'));
    await onFactorPost(page, factorPaths.passkey, (route) => respond(route, failure('error.otp.expired', 401)));
    await signInToFactor(page);
    await expect(code(page)).toBeVisible();
    await page.clock.runFor(31_000);
    await resend(page).click();
    await expect(screen(page, 'sent-code').getByRole('status')).toHaveText(quotaCopy);

    await code(page).fill('123456');
    await expect(screen(page, 'sent-code').getByRole('status')).toHaveText(
      'This code no longer works. Use another way to sign in.',
    );
    await expect(resend(page)).toHaveCount(0);
    await expect(useAnotherWay(page)).toBeEnabled();
  });

  test('with no other way to sign in, such a code only says it no longer works', async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) =>
      respond(route, ok(textChallenge({ suggested_method: 'sms_otp', alternative_methods: [] }))),
    );
    await recordPosts(page, factorPaths.alternative, () => refusal('error.2fa.sms.quota.exceeded'));
    await onFactorPost(page, factorPaths.passkey, (route) => respond(route, failure('error.otp.expired', 401)));
    await signInToFactor(page);
    await expect(code(page)).toBeVisible();
    await expect(useAnotherWay(page)).toHaveCount(0);
    await page.clock.runFor(31_000);
    await resend(page).click();
    await expect(screen(page, 'sent-code').getByRole('status')).toHaveText(quotaCopy);

    await code(page).fill('123456');
    await expect(screen(page, 'sent-code').getByRole('status')).toHaveText('This code no longer works.');
    await expect(resend(page)).toHaveCount(0);
  });
});

test('switching to a texted code and back goes through the alternative call without resend', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(totpChallenge())));
  const switches = await recordPosts(page, factorPaths.alternative, (index) =>
    ok(index === 0 ? textChallenge({ challenge_id: 'texted', suggested_method: 'totp' }) : totpChallenge()),
  );
  await signInToFactor(page);
  await expect(page.getByText('Enter the 6-digit code from your authenticator app')).toBeVisible();
  await useAnotherWay(page).click();
  await options(page).getByRole('button', { name: 'Text message code' }).click();

  await expect(page.getByText(textNote, { exact: true })).toBeVisible();
  await expect(page.getByText('Enter the code we texted you', { exact: true })).toBeVisible();
  await useAnotherWay(page).click();
  await options(page).getByRole('button', { name: 'Authenticator app' }).click();
  await expect(page.getByText('Enter the 6-digit code from your authenticator app')).toBeVisible();

  expect(switches).toEqual([
    { challenge_id: 'first-factor-challenge', method: 'sms_otp', relying_party_id: 'localhost' },
    { challenge_id: 'texted', method: 'totp', relying_party_id: 'localhost' },
  ]);
});

test('a switch the text quota refused is not the end: the list says why and keeps the other methods', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(totpChallenge())));
  await recordPosts(page, factorPaths.alternative, () => refusal('error.2fa.sms.quota.exceeded'));
  await signInToFactor(page);
  await useAnotherWay(page).click();
  await options(page).getByRole('button', { name: 'Text message code' }).click();

  const list = screen(page, 'methods');
  await expect(list.getByRole('alert')).toHaveText(quotaCopy);
  await expect(options(page).getByRole('button', { name: 'Email code' })).toBeEnabled();
  await expect(screen(page, 'ended')).toHaveCount(0);
  await list.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(code(page)).toBeVisible();
});

test('a switch the send limit refused keeps the current method and says when to try again', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(totpChallenge())));
  await recordPosts(page, factorPaths.alternative, () => refusal('error.2fa.rate_limit_exceeded', 300));
  await signInToFactor(page);
  await useAnotherWay(page).click();
  await options(page).getByRole('button', { name: 'Email code' }).click();

  await expect(screen(page, 'verify').getByRole('status')).toHaveText('Too many codes were sent. Try again in 5 minutes.');
  await expect(code(page)).toBeEnabled();
});

test('the text quota on the first code offers a recovery code instead of ending the sign-in', async ({ page }) => {
  await enrollment(page);
  const challenges = await recordPosts(page, factorPaths.challenge, () => refusal('error.2fa.sms.quota.exceeded'));
  const answer = tokens();
  const recovered = await recordPosts(page, factorPaths.recovery, () => ok(answer));
  await signInToFactor(page);

  const refused = screen(page, 'refused');
  await expect(refused).toContainText(quotaCopy);
  await expect(refused.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
  await expect(refused.getByRole('button', { name: 'Back to sign in', exact: true })).toBeVisible();
  await refused.getByRole('button', { name: 'Use a recovery code', exact: true }).click();
  await page.getByRole('textbox', { name: 'Recovery Code', exact: true }).fill('ABCD-EFGH-IJKL');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();

  await expectSignedIn(page, answer);
  expect(recovered).toMatchObject([{ recovery_code: 'ABCD-EFGH-IJKL' }]);
  expect(challenges).toEqual([{ relying_party_id: 'localhost' }]);
});

/** A refusal from a server that also names the sign-in's challenge and the methods still on offer. */
const refusalNaming = (id: string, fields: Record<string, unknown>, retryAfter?: number) => {
  const answer = refusal(id, retryAfter);
  return { ...answer, json: { ...(answer.json as Record<string, unknown>), ...fields } };
};

test('a refused first code that names the challenge offers its other methods and switches with its id', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) =>
    reply(
      route,
      refusalNaming('error.2fa.sms.quota.exceeded', {
        challenge_id: 'login-challenge',
        suggested_method: 'sms_otp',
        alternative_methods: ['totp', 'email_otp'],
      }),
    ),
  );
  const switches = await recordPosts(page, factorPaths.alternative, () =>
    ok(emailChallenge({ challenge_id: 'emailed', suggested_method: 'sms_otp' })),
  );
  await signInToFactor(page);

  const list = screen(page, 'methods');
  await expect(list.getByRole('alert')).toHaveText(quotaCopy);
  await expect(options(page).getByRole('button')).toHaveText([/^Authenticator app/i, /^Email code/i]);
  await expect(list.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0);
  await expect(list.getByRole('button', { name: 'Back to sign in', exact: true })).toBeVisible();
  await options(page).getByRole('button', { name: 'Email code' }).click();

  await expect(page.getByText(emailNote, { exact: true })).toBeVisible();
  expect(switches).toEqual([{ challenge_id: 'login-challenge', method: 'email_otp', relying_party_id: 'localhost' }]);
});

test('after a refused first code, a refused switch offers no Back to the code that was never sent', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) =>
    reply(
      route,
      refusalNaming('error.2fa.sms.quota.exceeded', {
        challenge_id: 'login-challenge',
        suggested_method: 'sms_otp',
        alternative_methods: ['totp', 'email_otp'],
      }),
    ),
  );
  await recordPosts(page, factorPaths.alternative, () =>
    refusalNaming('error.2fa.rate_limit_exceeded', { challenge_id: 'login-challenge', alternative_methods: ['totp'] }, 60),
  );
  await signInToFactor(page);
  await options(page).getByRole('button', { name: 'Email code' }).click();

  const list = screen(page, 'methods');
  await expect(list.getByRole('alert')).toHaveText('Too many codes were sent. Try again in 60 seconds.');
  await expect(options(page).getByRole('button')).toHaveText([/^Authenticator app/i]);
  await expect(list.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0);
  await expect(list.getByRole('button', { name: 'Back to sign in', exact: true })).toBeVisible();
  await expect(screen(page, 'sent-code')).toHaveCount(0);
});

test('a refused first code whose body names no usable method falls back to a recovery code', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) =>
    reply(route, refusalNaming('error.2fa.sms.quota.exceeded', { challenge_id: 'login-challenge', suggested_method: 'sms_otp' })),
  );
  await signInToFactor(page);

  await expect(screen(page, 'refused').getByRole('button', { name: 'Use a recovery code', exact: true })).toBeVisible();
});

/** A refusal under a key the login has no copy of, with the status the server answers it with. */
const otherRefusalNaming = (id: string, status: number, fields: Record<string, unknown>) => {
  const answer = failure(id, status);
  return { ...answer, json: { ...(answer.json as Record<string, unknown>), ...fields } };
};

test('a first code refused under another key shows the server text and offers the other methods', async ({ page }) => {
  await enrollment(page);
  await onFactorPost(page, factorPaths.challenge, (route) =>
    respond(
      route,
      otherRefusalNaming('error.sms.credit.empty', 402, {
        challenge_id: 'login-challenge',
        suggested_method: 'sms_otp',
        alternative_methods: ['totp', 'email_otp'],
      }),
    ),
  );
  const switches = await recordPosts(page, factorPaths.alternative, () =>
    ok(emailChallenge({ challenge_id: 'emailed', suggested_method: 'sms_otp' })),
  );
  await signInToFactor(page);

  const list = screen(page, 'methods');
  await expect(list.getByRole('alert')).toHaveText('Private translated server diagnostic');
  await expect(options(page).getByRole('button')).toHaveText([/^Authenticator app/i, /^Email code/i]);
  await options(page).getByRole('button', { name: 'Email code' }).click();

  await expect(page.getByText(emailNote, { exact: true })).toBeVisible();
  expect(switches).toEqual([{ challenge_id: 'login-challenge', method: 'email_otp', relying_party_id: 'localhost' }]);
});

test.describe('a resend refused under another key', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  test('keeps the code already sent and does not end the sign-in', async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge())));
    await recordPosts(page, factorPaths.alternative, () =>
      otherRefusalNaming('error.sms.project.daily_cap', 429, {
        challenge_id: 'first-factor-challenge',
        suggested_method: 'email_otp',
        alternative_methods: ['sms_otp', 'totp'],
      }),
    );
    const answer = tokens();
    const verified = await recordPosts(page, factorPaths.passkey, () => ok(answer));
    await signInToFactor(page);
    await expect(code(page)).toBeVisible();
    await page.clock.runFor(31_000);
    await resend(page).click();

    await expect(screen(page, 'sent-code').getByRole('status')).toHaveText('Private translated server diagnostic');
    await code(page).fill('123456');
    await expectSignedIn(page, answer);
    expect(verified).toMatchObject([{ challenge_id: 'first-factor-challenge', method: 'email_otp' }]);
  });
});

test.describe('a named refusal of a resend', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  test('keeps the code already sent', async ({ page }) => {
    await enrollment(page);
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(emailChallenge())));
    await recordPosts(page, factorPaths.alternative, () =>
      refusalNaming(
        'error.2fa.rate_limit_exceeded',
        { challenge_id: 'first-factor-challenge', suggested_method: 'email_otp', alternative_methods: ['sms_otp', 'totp'] },
        60,
      ),
    );
    const answer = tokens();
    const verified = await recordPosts(page, factorPaths.passkey, () => ok(answer));
    await signInToFactor(page);
    await expect(code(page)).toBeVisible();
    await page.clock.runFor(31_000);
    await resend(page).click();

    await expect(screen(page, 'sent-code').getByRole('status')).toHaveText('Too many codes were sent. Try again in 60 seconds.');
    await expect(page.getByText(emailNote, { exact: true })).toBeVisible();
    await code(page).fill('123456');
    await expectSignedIn(page, answer);
    expect(verified).toMatchObject([{ challenge_id: 'first-factor-challenge', method: 'email_otp' }]);
  });
});

test('the send limit on the first code says when to try again, and Try again sends no resend', async ({ page }) => {
  await enrollment(page);
  const challenges = await recordPosts(page, factorPaths.challenge, (index) =>
    index === 0 ? refusal('error.2fa.rate_limit_exceeded', 45) : ok(emailChallenge()),
  );
  await signInToFactor(page);

  const refused = screen(page, 'refused');
  await expect(refused).toContainText('Too many codes were sent. Try again in 45 seconds.');
  await refused.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByText(emailNote, { exact: true })).toBeVisible();
  expect(challenges).toEqual([{ relying_party_id: 'localhost' }, { relying_party_id: 'localhost' }]);
});
