import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import {
  choose,
  email,
  expectLoginPage,
  expectTitle,
  loginRequest,
  nameAccount,
  openRecovery,
  owes,
  passkeyStart,
  press,
  proveWithCode,
  recovered,
  refused,
  setUp,
  started,
} from './account-recovery.helpers';
import { appOrigin, expectSignedIn, jwt, password, setupEmailFlow, successUrl, tokens } from './email-verification.helpers';
import { corsHeaders, onFactorPost } from './enrollment-contract.helpers';
import appSettings from './responses/app-settings-default.json';

const whoTitle = 'Get back into your account';
const setupTitle = 'Set up a new login';
const doneTitle = 'Your new login is ready';
const helpTitle = 'Only an administrator can help';
const endedId = 'error.recovery.session.ended';
const recoveryLink = 'I have trouble signing in';
const adminToken = 'ABCD-EFGH';
const userId = 'linked-user';
const tokenSearch = loginRequest + '#' + new URLSearchParams({ recovery_token: adminToken, user_id: userId });

const exactText = (page: Page, text: string) => page.getByText(text, { exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const action = (page: Page, name: string) => link(page, name).or(button(page, name));
const forgotPassword = (page: Page) => page.getByRole('link', { name: 'Forgot Password?', exact: true });
const tokenInput = (page: Page) => page.getByRole('textbox', { name: /recovery token/i });
const createPasskey = (page: Page) => choose(page, 'Create a passkey');
const adminReply = { json: { next: 'admin' } };
const passkeyCopy =
  'You added a passkey. These old logins stopped working: passkeys, password, Google. You were logged out everywhere.';
const passwordCopy = 'You set a password. These old logins stopped working: Facebook. You were logged out everywhere.';
const codesGoOn = 'Codes and links to your verified email or phone go on working where the app offers them.';
const anotherAppCopy = 'Does another app not accept your new login? Use Forgot password there, or ask its administrator.';

async function expectRecoveryAddress(page: Page) {
  await expect(page).toHaveURL(
    (url) => url.origin === appOrigin && url.pathname === '/web/recovery' && url.search === loginRequest && url.hash === '',
  );
}

async function appFormSettings(page: Page, settings: Record<string, unknown> = {}) {
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: {
        ...appSettings,
        pkce_enabled: false,
        force_passwordless_login: false,
        defaults: { redirect: successUrl },
        ...settings,
      },
    }),
  );
}

async function fillNewPassword(page: Page) {
  const field = page.getByLabel(/^(?:new )?password$/i);
  await field.fill(password);
  const confirmation = page.getByLabel(/^(?:confirm|repeat|retype)(?: (?:your|new))? password$/i);
  if (await confirmation.isVisible()) await confirmation.fill(password);
  await page
    .getByRole('button', {
      name: /^(?:set (?:a |new )?password|change password|reset password|save(?: new password)?|continue)$/i,
    })
    .click();
}

async function submitRecoveryPassword(page: Page) {
  await choose(page, 'Set a password');
  await fillNewPassword(page);
}

function expectMethods(page: Page, names: string[]) {
  return expect(
    page.getByRole('button', {
      name: /^(?:Authenticator app|Text a code to |Email a code|Recovery code)/,
    }),
  ).toHaveText(names);
}

test('REQ-1 advertises recovery on the login form and carries the login request', async ({ page }) => {
  await setupEmailFlow(page);
  await appFormSettings(page, { recovery: { methods: ['admin_request'] } });

  await page.goto(appOrigin + '/web/signin' + loginRequest);

  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(forgotPassword(page)).toBeVisible();
  await link(page, recoveryLink).click();
  await expectTitle(page, whoTitle);
  await expect(page.getByText('Lost a password: use Forgot password.', { exact: false })).toBeVisible();
  await expect(page.getByText('Lost a passkey: log in and remove it in your profile.', { exact: false })).toHaveCount(0);
  await expectRecoveryAddress(page);
  await button(page, 'Back to login').click();
  await expectLoginPage(page);
});

for (const [label, settings] of [
  ['legacy settings', {}],
  ['an empty method list', { recovery: { methods: [] } }],
] as const) {
  test('REQ-1 hides the recovery link with ' + label, async ({ page }) => {
    await setupEmailFlow(page);
    await appFormSettings(page, settings);

    await page.goto(appOrigin + '/web/signin' + loginRequest);

    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
    await expect(forgotPassword(page)).toBeVisible();
    await expect(link(page, recoveryLink)).toHaveCount(0);
  });
}

test('REQ-3 keeps steps in one address and starts over on reload', async ({ page }) => {
  const net = await openRecovery(page, { verify: [setUp('password')] });
  await proveWithCode(page);
  await expectTitle(page, setupTitle);
  await expectRecoveryAddress(page);

  await page.reload();

  await expectTitle(page, whoTitle);
  await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toHaveValue('');
  await expectRecoveryAddress(page);
  expect(net.paths()).toEqual(['verify']);
});

test('REQ-4 strips a linked token and waits for Continue even when recovery is switched off', async ({ page }) => {
  const net = await openRecovery(page, { verify: [setUp('password')] }, { methods: [], search: tokenSearch });

  await expectRecoveryAddress(page);
  await expectTitle(page, 'Enter your recovery token');
  await expect(tokenInput(page)).toHaveValue(adminToken);
  await expect(button(page, 'Continue')).toBeEnabled();
  expect(net.paths()).toEqual([]);

  await press(page, 'Continue');

  await expectTitle(page, setupTitle);
  expect(net.sent).toMatchObject([{ path: 'verify', body: { method: 'admin_token', code: adminToken, user_id: userId } }]);
  await expectRecoveryAddress(page);
});

test('REQ-2 accepts a manually entered administrator token when no methods are enabled', async ({ page }) => {
  const net = await openRecovery(page, { verify: [setUp('password')] }, { methods: [] });
  await nameAccount(page);

  await expect(action(page, 'Email me a code')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Use a recovery code/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Ask an administrator/ })).toHaveCount(0);
  await action(page, 'I have a token from an administrator').click();
  await expectTitle(page, 'Enter your recovery token');
  await tokenInput(page).fill(adminToken);
  await press(page, 'Continue');

  await expectTitle(page, setupTitle);
  expect(net.sent).toMatchObject([{ path: 'verify', body: { method: 'admin_token', code: adminToken, email } }]);
});

test('REQ-7 asks for an identifier before sending an administrator request from a linked user ID', async ({ page }) => {
  const net = await openRecovery(
    page,
    {
      verify: [adminReply],
      'admin-request': [{ status: 204, json: undefined }],
    },
    { methods: ['admin_request'], search: tokenSearch },
  );
  await press(page, 'Continue');
  await expectTitle(page, helpTitle);

  await press(page, 'Ask an administrator');

  const identifier = page.getByRole('textbox', { name: 'Email', exact: true });
  await expect(identifier).toBeVisible();
  expect(net.paths()).toEqual(['verify']);
  await identifier.fill(email);
  await press(page, 'Continue');

  await expectTitle(page, 'We told the administrator');
  await expect(
    exactText(page, 'If we found your account, an administrator got your request. They contact you to check that it is you.'),
  ).toBeVisible();
  expect(net.paths()).toEqual(['verify', 'admin-request']);
  expect(net.sent.find(({ path }) => path === 'admin-request')?.body).toMatchObject({ email });
  expect(net.sent.find(({ path }) => path === 'admin-request')?.body).not.toHaveProperty('user_id');
});

test('REQ-6 explains email-code delivery without revealing whether an email exists', async ({ page }) => {
  const net = await openRecovery(page, { start: [started] }, { methods: ['email_code'] });
  await nameAccount(page);
  await expect(action(page, 'I have a token from an administrator')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Use a recovery code/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Ask an administrator/ })).toHaveCount(0);

  await press(page, 'Email me a code');

  await expectTitle(page, 'Check your email');
  await expect(
    exactText(page, 'If ann@example.com is the verified address of an account, a code is on its way. It works for 10 minutes.'),
  ).toBeVisible();
  await expect(action(page, 'Send a new code')).toBeVisible();
  expect(net.sent).toMatchObject([{ path: 'start', body: { email } }]);
});

test('REQ-5 a passkey-only app offers phone and username and uses neutral email copy for a username', async ({ page }) => {
  const net = await openRecovery(page, { start: [started] });
  await appFormSettings(page, {
    auth_strategies: [{ type: 'passkey', strategy: {} }],
    recovery: { methods: ['email_code'] },
  });
  await page.reload();
  await expectTitle(page, whoTitle);
  await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toBeVisible();
  await expect(action(page, 'Use a phone number')).toBeVisible();

  await action(page, 'Use a username').click();
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill('ann-reader');
  await press(page, 'Continue');
  await press(page, 'Email me a code');

  await expectTitle(page, 'Check your email');
  await expect(
    exactText(page, 'If this account has a verified email address, a code is on its way. It works for 10 minutes.'),
  ).toBeVisible();
  expect(net.sent).toMatchObject([{ path: 'start', body: { username: 'ann-reader' } }]);
});

test('REQ-9 shows only the listed factors, in server order, with instructions if none can be used', async ({ page }) => {
  await openRecovery(page, {
    verify: [
      owes(
        { method: 'sms_otp', sent_to: '+61*****12' },
        { method: 'totp' },
        { method: 'email_otp' },
        { method: 'recovery_code' },
      ),
    ],
  });

  await proveWithCode(page);

  await expectTitle(page, 'One more check');
  await expect(exactText(page, 'Your account has a second factor. Use one of these.')).toBeVisible();
  await expectMethods(page, ['Text a code to +61*****12', 'Authenticator app', 'Email a code', 'Recovery code']);
  await expect(page.getByRole('button', { name: /passkey|security key/i })).toHaveCount(0);
  await expect(
    exactText(page, "A passkey or a security key can't be used here. You have none of these? Only an administrator can help."),
  ).toBeVisible();
});

test('REQ-8 explains that the second factor cannot be checked when no factor can be answered', async ({ page }) => {
  await openRecovery(page, { verify: [owes()] });

  await proveWithCode(page);

  await expectTitle(page, helpTitle);
  await expect(
    exactText(page, "Your account has a second factor, and we can't check it here. Ask an administrator for a recovery token."),
  ).toBeVisible();
  await expect(button(page, 'Ask an administrator')).toBeVisible();
});

test('REQ-8 an admin outcome explains that nothing changed and only offers configured requests', async ({ page }) => {
  await openRecovery(page, { verify: [adminReply] }, { methods: ['recovery_code'] });

  await proveWithCode(page);

  await expectTitle(page, helpTitle);
  await expect(
    exactText(page, "This app needs a second factor that you can't set up here. Nothing was changed on your account."),
  ).toBeVisible();
  await expect(button(page, 'Ask an administrator')).toHaveCount(0);
});

test('REQ-10 warns before setup and lets the person read alternatives and cancel', async ({ page }) => {
  const net = await openRecovery(page, { verify: [setUp('passkey', 'password')] });
  await proveWithCode(page);

  await expectTitle(page, setupTitle);
  await expect(exactText(page, 'Your old logins stop working')).toBeVisible();
  await expect(exactText(page, 'You have 10 minutes.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Create a passkey/ }).or(button(page, 'Set a password'))).toHaveText([
    /^Create a passkey/,
    /^Set a password/,
  ]);

  await action(page, 'What to do instead').click();
  await expect(page.getByText("Use this only if you can't log in in any way.", { exact: false })).toBeVisible();
  await expect(exactText(page, codesGoOn)).toHaveCount(1);
  await action(page, 'Cancel').click();

  await expectLoginPage(page);
  expect(net.paths()).toEqual(['verify']);
});

test('REQ-11 passkey recovery shows Google and six codes, then returns to login without a session', async ({ page }) => {
  const net = await openRecovery(page, {
    verify: [setUp('passkey', 'password')],
    'passkey/start': [passkeyStart],
    'passkey/complete': [recovered({ removed: ['passkey', 'password', 'google'], recovery_codes_left: 6 })],
  });
  await proveWithCode(page);

  await createPasskey(page);

  await expectTitle(page, doneTitle);
  await expect(exactText(page, passkeyCopy)).toBeVisible();
  await expect(exactText(page, codesGoOn)).toBeVisible();
  await expect(
    exactText(page, 'A Google login with your verified email address can connect again in an app that allows it.'),
  ).toBeVisible();
  await expect(exactText(page, anotherAppCopy)).toBeVisible();
  await expect(
    exactText(page, 'You have 6 recovery codes left. Replace them after you log in. Whoever has the old ones could use them.'),
  ).toBeVisible();
  expect(net.paths()).toEqual(['verify', 'passkey/start', 'passkey/complete']);
  await action(page, 'Log in').click();
  await expectLoginPage(page);
});

test('REQ-12 password recovery names Facebook and explains the need for the authenticator with no codes left', async ({
  page,
}) => {
  await openRecovery(page, {
    verify: [owes({ method: 'totp' })],
    'second-factor/verify': [setUp('password')],
    password: [recovered({ set_up: 'password', removed: ['facebook'], recovery_codes_left: 0 })],
  });
  await proveWithCode(page);
  await expectTitle(page, 'One more check');
  await expectMethods(page, ['Authenticator app']);
  await press(page, 'Authenticator app');
  await page.getByRole('textbox').fill('12345678');
  await press(page, 'Continue');
  await expectTitle(page, setupTitle);

  await submitRecoveryPassword(page);

  await expectTitle(page, doneTitle);
  await expect(exactText(page, passwordCopy)).toBeVisible();
  await expect(
    exactText(page, 'A Facebook login with your verified email address can connect again in an app that allows it.'),
  ).toBeVisible();
  await expect(exactText(page, 'You have no recovery codes left. You need your authenticator app to log in.')).toBeVisible();
  await expect(exactText(page, anotherAppCopy)).toBeVisible();
  await action(page, 'Log in').click();
  await expectLoginPage(page);
});

test('REQ-12 uses singular code wording and the generic name for an unknown provider', async ({ page }) => {
  await openRecovery(page, {
    verify: [setUp('passkey')],
    'passkey/start': [passkeyStart],
    'passkey/complete': [recovered({ removed: ['example_unknown_provider'], recovery_codes_left: 1 })],
  });
  await proveWithCode(page);

  await createPasskey(page);

  await expectTitle(page, doneTitle);
  await expect(
    exactText(
      page,
      'You added a passkey. These old logins stopped working: another provider. You were logged out everywhere.',
    ),
  ).toBeVisible();
  await expect(
    exactText(page, 'A provider login with your verified email address can connect again in an app that allows it.'),
  ).toBeVisible();
  await expect(page.getByText(/You have 1 recovery code left\./)).toBeVisible();
});

test('REQ-13 a definitive ended response shows the ordinary expiration copy and restarts recovery', async ({ page }) => {
  await openRecovery(page, { verify: [setUp('password')], password: [refused(endedId, 401)] });
  await proveWithCode(page);

  await submitRecoveryPassword(page);

  await expectTitle(page, 'This recovery has ended');
  await expect(exactText(page, 'Start again to get back into your account.')).toBeVisible();
  await action(page, 'Start again').click();
  await expectTitle(page, whoTitle);
  await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toHaveValue('');
  await expectRecoveryAddress(page);
});

test('REQ-13 incomplete finish explains that an old login may still work', async ({ page }) => {
  await openRecovery(page, {
    verify: [setUp('password')],
    password: [refused('error.recovery.incomplete', 500)],
  });
  await proveWithCode(page);

  await submitRecoveryPassword(page);

  await expectTitle(page, 'Your new login is saved');
  await expect(
    exactText(page, 'Your new login method is saved, but an old one may still work. Contact the service.'),
  ).toBeVisible();
  await expect(exactText(page, 'Raw server text')).toHaveCount(0);
  await expect(page.getByText(/stopped working|logged out|go on working/)).toHaveCount(0);
  await action(page, 'Log in').click();
  await expectLoginPage(page);
});

test('REQ-14 a recovery rate limit gives the five-minute retry time without raw server text', async ({ page }) => {
  await openRecovery(page);
  const answer = refused('error.recovery.rate_limited', 429);
  await onFactorPost(page, '/auth/recovery/verify', (route) =>
    route.fulfill({
      ...answer,
      headers: { ...corsHeaders, 'retry-after': '300' },
    }),
  );

  await proveWithCode(page);

  await expectTitle(page, 'Enter a recovery code');
  await expect(exactText(page, 'Too many tries. Try again in 5 minutes.')).toBeVisible();
  await expect(exactText(page, 'Raw server text')).toHaveCount(0);
});

test('REQ-15 a lost passkey finish followed by Ended offers login or restart without automatic retry', async ({ page }) => {
  const net = await openRecovery(page, {
    verify: [setUp('passkey')],
    'passkey/start': [passkeyStart, refused(endedId, 401)],
    'passkey/complete': ['lost'],
  });
  await proveWithCode(page);
  await expectTitle(page, setupTitle);

  await createPasskey(page);

  await expect.poll(net.paths).toEqual(['verify', 'passkey/start', 'passkey/complete']);
  await expect(page.getByRole('button', { name: /^Create a passkey/ })).toBeEnabled();
  expect(net.paths()).toEqual(['verify', 'passkey/start', 'passkey/complete']);
  await createPasskey(page);

  await expectTitle(page, "We can't tell if your new login was saved");
  await expect(exactText(page, 'Try to log in with it first. If that does not work, start again.')).toBeVisible();
  await expect(action(page, 'Log in')).toBeVisible();
  expect(net.paths()).toEqual(['verify', 'passkey/start', 'passkey/complete', 'passkey/start']);
  await action(page, 'Start again').click();
  await expectTitle(page, whoTitle);
});

for (const passwordOffered of [true, false]) {
  test(
    'REQ-14 a closed passkey prompt gives the right fallback with password offered: ' + passwordOffered,
    async ({ page }) => {
      const methods = passwordOffered ? ['passkey', 'password'] : ['passkey'];
      const net = await openRecovery(
        page,
        { verify: [setUp(...methods)], 'passkey/start': [passkeyStart] },
        { closesPrompt: true },
      );
      await proveWithCode(page);

      await createPasskey(page);

      await expectTitle(page, setupTitle);
      await expect(
        exactText(
          page,
          passwordOffered
            ? "The passkey wasn't created. It needs your fingerprint, face or PIN. Try again or set a password."
            : "The passkey wasn't created. It needs your fingerprint, face or PIN. Try again, or use another device.",
        ),
      ).toBeVisible();
      expect(net.paths()).toEqual(['verify', 'passkey/start']);
    },
  );
}

async function openReset(page: Page, response: object) {
  await setupEmailFlow(page);
  await appFormSettings(page);
  const changes: string[] = [];
  await onFactorPost(page, '/auth/password/change', (route) => {
    changes.push(route.request().method());
    return route.fulfill({ headers: corsHeaders, json: response });
  });
  const token = jwt({ type: 'reset_password', email });
  return {
    changes,
    goto: () => page.goto(appOrigin + '/web/password/reset?' + new URLSearchParams({ token })),
  };
}

test('REQ-17 a password_changed reset requires a fresh login and defers its redirect until then', async ({ page }) => {
  const target = successUrl + '?after=password-reset';
  const reset = await openReset(page, { status: 'password_changed', redirect_url: target });
  const logins: string[] = [];
  await onFactorPost(page, '/auth/login', (route) => {
    logins.push(route.request().method());
    return route.fulfill({ headers: corsHeaders, json: tokens() });
  });
  await onFactorPost(page, '/auth/redirect/check', (route) =>
    route.fulfill({ headers: corsHeaders, json: { redirect_url: target } }),
  );
  await reset.goto();

  await fillNewPassword(page);

  await expectTitle(page, 'Your password is changed');
  await expect(exactText(page, 'Log in with your new password.')).toBeVisible();
  expect(reset.changes).toEqual(['POST']);
  expect(logins).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('access'))).toBeNull();
  await action(page, 'Log in').click();
  await expect(page).toHaveURL((url) => url.pathname === '/web/signin');
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  expect(logins).toEqual([]);

  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /^(?:sign|log) in$/i }).click();

  await expect(page).toHaveURL((url) => url.pathname === '/signed-in' && url.searchParams.get('after') === 'password-reset');
  await expect(page.getByRole('heading', { name: 'Authentication complete' })).toBeVisible();
  expect(logins).toEqual(['POST']);
});

test('REQ-18 a legacy token-bearing reset still completes sign-in', async ({ page }) => {
  const response = tokens();
  const reset = await openReset(page, response);
  await reset.goto();

  await fillNewPassword(page);

  await expectSignedIn(page, response);
  expect(reset.changes).toEqual(['POST']);
});
