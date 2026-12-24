import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appId, button, email, empty, owed } from './cookie-app.helpers';
import {
  appOrigin,
  codeInput,
  codeStep,
  jwt,
  password,
  setupEmailFlow,
  stopClock,
  submitCredentials,
  successUrl,
  waitForResend,
} from './email-verification.helpers';
import { factorChallenge, factorPaths, statePath } from './enrollment-contract.helpers';
import { complete, openForm, setupNative } from './google-native.helpers';
import { submit, watchFor } from './hosted-page.helpers';
import { setupPasswordless } from './passwordless-approval.helpers';
import { err, mockRoute } from './push-runtime.helpers';
import { keyButton, mailbox, mockCeremony, openKeyForm, setupKeyApp, stubKeyBrowser } from './security-keys.helpers';

const verifyError = "We couldn't verify the code. Go back and start again.";
const passwordlessError = 'This verification request is no longer available. Start again to request a new link or code.';
const validate = '/auth/validate';
const passwordless = '/auth/passwordless/complete';
const cases = [
  ['password sign-in', '/auth/login', "We couldn't sign you in. Check your details and try again."],
  ['password sign-up', '/auth/register', "We couldn't create your account. Check the information you entered and try again."],
  ['password reset', '/auth/password/change', "We couldn't save your password. Try again."],
  ['passwordless code', passwordless, passwordlessError],
  ['emailed verification code', validate, verifyError],
] as const;
type Action = (typeof cases)[number][0];

const manual = `/web/verify-challenge-otp?${new URLSearchParams({
  app_id: appId,
  challenge_id: 'manual',
  type: 'passwordless',
  challenge_type: 'otp',
  email,
})}`;

async function prepare(page: Page, action: Action): Promise<() => Promise<void>> {
  await setupPasswordless(page, { pkce: false, magic: false });
  switch (action) {
    case 'password sign-in':
    case 'password sign-up': {
      const flow = action === 'password sign-in' ? 'signin' : 'signup';
      await page.goto(`/web/${flow}`);
      return () => submit(page, flow);
    }
    case 'password reset':
      await page.goto(`/web/password/reset?token=${jwt({ type: 'password_reset' })}`);
      await page.getByLabel('New password', { exact: true }).fill(password);
      return () => button(page, 'Save new password').click();
    case 'passwordless code':
      await page.goto(manual);
      return () => page.getByRole('textbox', { name: 'Verification code' }).fill('613907');
    case 'emailed verification code': {
      const first = { ...codeStep('first'), message: 'Enter the original email code.' };
      await mockRoute(page, '/auth/login', 'POST', () => ({ json: first }));
      await submitCredentials(page, 'signin');
      const input = page.getByRole('textbox', { name: first.message, exact: true });
      await expect(input).toBeEnabled();
      return () => input.fill('123456');
    }
  }
}

async function guard(page: Page) {
  const before = page.url();
  const signedInNeverShown = await watchFor(page, '[data-testid="signed-in"]');
  const departures: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(successUrl)) departures.push(request.url());
  });
  return async (stay = true) => {
    await signedInNeverShown();
    await expect(page.getByRole('heading', { name: "You're signed in" })).toHaveCount(0);
    expect(departures).toEqual([]);
    if (stay) await expect(page).toHaveURL(before);
  };
}

// Omit requires_2fa deliberately: the token itself identifies the step.
for (const [action, path, error] of cases) {
  for (const step of ['second factor', 'emailed code', 'no next step'] as const) {
    const staysHere = step === 'no next step' || (action === 'passwordless code' && step === 'emailed code');
    const result = staysHere ? 'shows an error here' : `asks for the ${step}`;
    test(`after a ${action}, an empty cookie answer with ${step} ${result} instead of finishing`, async ({ page }) => {
      const perform = await prepare(page, action);
      const noSuccess = await guard(page);
      const answer = step === 'second factor' ? owed : step === 'emailed code' ? codeStep('next-email') : {};
      const requests = await mockRoute(page, path, 'POST', () => ({ json: { ...empty, ...answer } }));
      await mockRoute(page, statePath, 'GET', () => ({ json: { enrollment: 'verify', totp_digits: 6 } }));
      await mockRoute(page, factorPaths.challenge, 'POST', () => ({ json: factorChallenge({ totp_digits: 6 }) }));
      await perform();

      if (staysHere) {
        await expect(page.getByText(error, { exact: true })).toBeVisible();
      } else if (step === 'second factor') {
        await expect(page).toHaveURL((url) => url.pathname === '/web/two-factor-verify');
        await expect(page.getByText('Enter the 6-digit code from your authenticator app')).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeEnabled();
      } else {
        await expect(codeInput(page)).toBeEnabled();
        const checks = await mockRoute(page, validate, 'POST', () => err(400, 'error.otp.incorrect'));
        await codeInput(page).fill('654321');
        await expect.poll(() => checks[0]?.postDataJSON()).toMatchObject({ challenge_id: 'next-email', otp: '654321' });
      }
      expect(requests).toHaveLength(1);
      await noSuccess(staysHere);
    });
  }
}

test('a resend with no cookies or next step reports that the code could not be verified', async ({ page }) => {
  await setupEmailFlow(page);
  await stopClock(page);
  const sent = await mockRoute(page, '/auth/login', 'POST', (_, i) => ({ json: i ? empty : codeStep() }));
  await submitCredentials(page, 'signin');
  await expect(codeInput(page)).toBeVisible();
  const noSuccess = await guard(page);
  await (await waitForResend(page)).click();
  await expect(page.getByText(verifyError, { exact: true })).toBeVisible();
  expect(sent).toHaveLength(2);
  await noSuccess();
});

for (const [kind, label] of [
  ['passkey', 'passkey'],
  ['webauthn', 'security key'],
] as const) {
  test(`an empty ${label} answer with no step offers another sign-in method without leaving`, async ({ page }) => {
    await setupKeyApp(page, 'sign_in');
    await stubKeyBrowser(page, 'signin');
    const { completes } = await mockCeremony(page, 'signin', empty, kind);
    await (await openKeyForm(page, 'signin')).fill(mailbox);
    const noSuccess = await guard(page);
    await keyButton(page, 'signin', kind).click();
    await expect(
      page.getByText(`We couldn't complete ${label} sign-in. Try again or use another sign-in method.`, { exact: true }),
    ).toBeVisible();
    expect(completes).toHaveLength(1);
    await noSuccess();
  });
}

test('the Google picker reports an unfinished sign-in instead of leaving on an empty answer', async ({ page }) => {
  await setupNative(page);
  const attempts = await mockRoute(page, complete, 'POST', () => ({ json: empty }));
  await openForm(page);
  const noSuccess = await guard(page);
  await page.getByRole('button', { name: /^google$/i }).click();
  await expect(
    page.getByText("We couldn't sign you in with Google. Try again or use another sign-in method.", { exact: true }),
  ).toBeVisible();
  expect(attempts).toHaveLength(1);
  await noSuccess();
});

test('an opened email link with neither cookies nor a step asks for a new request', async ({ page }) => {
  await setupPasswordless(page, { pkce: false });
  const completions = await mockRoute(page, passwordless, 'POST', () => ({ json: empty }));
  const neverSignedIn = await watchFor(page, '[data-testid="signed-in"]');
  const url = `${appOrigin}/web/verify-challenge-otp?${new URLSearchParams({
    app_id: appId,
    challenge_id: 'link',
    otp: '613907',
  })}`;
  await page.goto(url);
  await expect(page.getByText(passwordlessError, { exact: true })).toBeVisible();
  await neverSignedIn();
  await expect(page).toHaveURL((current) => current.pathname === '/web/verify-challenge-otp');
  expect(completions[0]?.postDataJSON()).toMatchObject({ challenge_id: 'link', otp: '613907' });
});
