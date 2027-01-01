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
import { expectSignedIn, tokens } from './email-verification.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { fillCredentials } from './passwordless-approval.helpers';

// The steps of the recovery on the demo app, against a mocked server.

const newPassword = 'N3w-Str0ng!Password';
const sent = (challenge_id: string) => ({
  json: { challenge_id, expires_in: 300, code_length: 6, sent_to: '+61*****12' },
});
const sms = { method: 'sms_otp', sent_to: '+61*****12' };

test('an emailed code and a new passkey lead to the login page, with nobody logged in', async ({ page }) => {
  const server = await openRecovery(page, {
    start: [started],
    verify: [refused('error.recovery.proof.invalid', 401), setUp('passkey', 'password')],
    'passkey/start': [passkeyStart],
    'passkey/complete': [recovered({ removed: ['passkey', 'google'], recovery_codes_left: 6 })],
  });
  await expectTitle(page, 'Get back into your account');
  await nameAccount(page);
  expect(server.sent).toEqual([]);

  await choose(page, 'Email me a code');
  await expectTitle(page, 'Check your email');
  await expect(page.getByText(`If ${email} is the verified address of an account`).first()).toBeVisible();
  const code = page.getByRole('textbox');
  // The last digit sends the code.
  await code.fill('11111111');
  await expect(page.getByRole('alert')).toHaveText('That code is wrong or no longer works.');
  await code.fill('12345678');

  await expectTitle(page, 'Set up a new login');
  await press(page, 'Create a passkey');
  await expectTitle(page, 'Your new login is ready');
  await expect(page.getByText('You added a passkey.')).toBeVisible();
  await expect(page.getByText('A Google login with your verified email address')).toBeVisible();
  await expect(page.getByText('You have 6 recovery codes left.')).toBeVisible();
  expect(server.sent.map(({ path, body }) => [path, body])).toMatchObject([
    ['start', { email }],
    ['verify', { method: 'email_code', recovery_id: 'recovery-1', code: '11111111' }],
    ['verify', { method: 'email_code', recovery_id: 'recovery-1', code: '12345678' }],
    ['passkey/start', { relying_party_id: 'localhost' }],
    ['passkey/complete', { challenge_id: 'passkey-1' }],
  ]);

  await press(page, 'Log in');
  await expectLoginPage(page);
});

test('a recovery code, an authenticator code and a new password', async ({ page }) => {
  const server = await openRecovery(page, {
    verify: [owes({ method: 'totp' }, sms)],
    'second-factor/verify': [refused('error.recovery.proof.invalid', 401), setUp('passkey', 'password')],
    password: [recovered({ set_up: 'password' })],
  });
  await proveWithCode(page);
  await expectTitle(page, 'One more check');
  await expect(page.getByText("A passkey or a security key can't be used here.")).toBeVisible();

  await press(page, 'Authenticator app');
  const code = page.getByRole('textbox', { name: 'Code from your authenticator app' });
  await code.fill('111111');
  await press(page, 'Continue');
  await expect(page.getByRole('alert')).toHaveText('That code is wrong or no longer works.');
  await code.fill('123456');
  await press(page, 'Continue');

  await press(page, 'Set a password');
  await expectTitle(page, 'Set a password');
  await press(page, 'Back');
  await expectTitle(page, 'Set up a new login');
  await press(page, 'Set a password');
  await page.getByLabel('New password', { exact: true }).fill(newPassword);
  await press(page, 'Save new password');
  await expectTitle(page, 'Your new login is ready');
  await expect(page.getByText('You have no recovery codes left. You need your authenticator app to log in.')).toBeVisible();
  expect(server.sent.at(-1)).toMatchObject({ path: 'password', body: { password: newPassword } });

  await press(page, 'Log in');
  await expectLoginPage(page);
});

test('a texted second factor, and the way back to the others', async ({ page }) => {
  const server = await openRecovery(page, {
    verify: [owes(sms, { method: 'recovery_code' })],
    'second-factor/send': [sent('challenge-1'), sent('challenge-2')],
    'second-factor/verify': [setUp('passkey')],
  });
  await proveWithCode(page);
  await press(page, 'Text a code to +61*****12');
  await expect(page.getByRole('textbox', { name: 'Code sent to +61*****12' })).toBeVisible();
  await press(page, 'Use another way');
  await press(page, 'Recovery code');
  await expect(page.getByRole('textbox', { name: 'Recovery code' })).toHaveValue('');
  await press(page, 'Use another way');
  await press(page, 'Text a code to +61*****12');
  await page.getByRole('textbox', { name: 'Code sent to +61*****12' }).fill('123456');
  await press(page, 'Continue');
  await expectTitle(page, 'Set up a new login');
  await expect(page.getByRole('button', { name: 'Set a password' })).toHaveCount(0);
  expect(server.sent.at(-1)?.body).toEqual({ method: 'sms_otp', code: '123456', challenge_id: 'challenge-2' });
});

test('a token typed by hand', async ({ page }) => {
  const server = await openRecovery(page, { verify: [setUp('passkey')] }, { methods: [] });
  await nameAccount(page);
  await expect(page.getByRole('list').getByRole('button')).toHaveCount(1);
  await choose(page, 'I have a token from an administrator');
  await page.getByRole('textbox', { name: 'Recovery token' }).fill('AB12-CD34');
  await press(page, 'Continue');
  await expectTitle(page, 'Set up a new login');
  expect(server.sent[0]?.body).toMatchObject({ method: 'admin_token', email });
});

test('a typed code is forgotten when its step is left', async ({ page }) => {
  await openRecovery(page, { verify: [owes({ method: 'totp' }, { method: 'recovery_code' })] });
  await nameAccount(page);
  const code = page.getByRole('textbox');
  await choose(page, 'Use a recovery code');
  await code.fill('abcd-efgh');
  await press(page, 'Back');
  await choose(page, 'Use a recovery code');
  await expect(code).toHaveValue('');
  await code.fill('abcd-efgh');
  await press(page, 'Continue');

  await press(page, 'Authenticator app');
  await code.fill('123456');
  await press(page, 'Use another way');
  await press(page, 'Authenticator app');
  await expect(code).toHaveValue('');
});

test('the token of the link comes back with its step, in place of what was typed over it', async ({ page }) => {
  const server = await openRecovery(
    page,
    { verify: [refused('error.recovery.session.ended', 401)] },
    { search: `${loginRequest}#recovery_token=AB12-CD34` },
  );
  const token = page.getByRole('textbox', { name: 'Recovery token' });
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await press(page, 'Continue');
  await expect(token).toHaveValue('AB12-CD34');
  await token.fill('typed');
  await press(page, 'Back');
  await choose(page, 'I have a token from an administrator');
  await expect(token).toHaveValue('AB12-CD34');
  await press(page, 'Continue');

  await press(page, 'Start again');
  await nameAccount(page);
  await choose(page, 'I have a token from an administrator');
  await expect(token).toHaveValue('');
  expect(server.sent[0]?.body).toMatchObject({ code: 'AB12-CD34' });
});

test('an administrator is asked', async ({ page }) => {
  const server = await openRecovery(page, { 'admin-request': [{ json: { status: 'ok' } }] });
  await nameAccount(page);
  await choose(page, 'Ask an administrator');
  await expectTitle(page, 'We told the administrator');
  expect(server.sent.map(({ body }) => body)).toMatchObject([{ email }]);
  await press(page, 'Back to login');
  await expectLoginPage(page);
});

for (const [name, answer, text] of [
  ['no factor that can be answered', owes(), "and we can't check it here"],
  ['no login left to set up', { json: { next: 'admin' } }, 'Nothing was changed on your account.'],
] as const) {
  test(`only an administrator can help: ${name}`, async ({ page }) => {
    await openRecovery(page, { verify: [answer], 'admin-request': [{ json: { status: 'ok' } }] });
    await proveWithCode(page);
    await expectTitle(page, 'Only an administrator can help');
    await expect(page.getByText(text)).toBeVisible();
    await press(page, 'Ask an administrator');
    await expectTitle(page, 'We told the administrator');
  });
}

test('an ended recovery starts again at the first step', async ({ page }) => {
  await openRecovery(page, { verify: [setUp('password')], password: [refused('error.recovery.session.ended', 401)] });
  await proveWithCode(page);
  await press(page, 'Set a password');
  await page.getByLabel('New password', { exact: true }).fill(newPassword);
  await press(page, 'Save new password');
  await expectTitle(page, 'This recovery has ended');
  await press(page, 'Start again');
  await expectTitle(page, 'Get back into your account');
});

test('a finish that got no answer does not say that nothing was changed', async ({ page }) => {
  await openRecovery(page, {
    verify: [setUp('password')],
    password: ['lost', refused('error.recovery.session.ended', 401)],
  });
  await proveWithCode(page);
  await press(page, 'Set a password');
  await page.getByLabel('New password', { exact: true }).fill(newPassword);
  await press(page, 'Save new password');
  await expect(page.getByRole('alert')).toHaveText('Check your connection and try again.');
  await press(page, 'Save new password');
  await expectTitle(page, "We can't tell if your new login was saved");
  await expect(page.getByText('Nothing was changed')).toHaveCount(0);
  await press(page, 'Log in');
  await expectLoginPage(page);
});

test('an old login that may still work', async ({ page }) => {
  await openRecovery(page, {
    verify: [setUp('passkey')],
    'passkey/start': [passkeyStart],
    'passkey/complete': [refused('error.recovery.incomplete', 500)],
  });
  await proveWithCode(page);
  await press(page, 'Create a passkey');
  await expectTitle(page, 'Your new login is saved');
  await expect(page.getByText(/stopped working|logged out|go on working/)).toHaveCount(0);
  await press(page, 'Log in');
  await expectLoginPage(page);
});

test('a closed passkey prompt and the advice keep the recovery', async ({ page }) => {
  const server = await openRecovery(
    page,
    { verify: [setUp('passkey', 'password')], 'passkey/start': [passkeyStart, passkeyStart] },
    { closesPrompt: true },
  );
  await proveWithCode(page);
  await press(page, 'Create a passkey');
  await expect(page.getByRole('alert')).toHaveText("The passkey wasn't created. It needs your fingerprint, face or PIN. Try again or set a password.");
  await press(page, 'Create a passkey');
  await expect.poll(() => server.paths().filter((path) => path === 'passkey/start')).toHaveLength(2);
  await expect(page.getByRole('alert')).toBeVisible();
  await press(page, 'What to do instead');
  await expect(page.getByText('Lost a passkey: log in and remove it in your profile.')).toBeVisible();
  await press(page, 'Set a password');
  await expectTitle(page, 'Set a password');
});

for (const [name, path, save, leave, title] of [
  ['passkey', 'passkey/complete', 'Create a passkey', 'Cancel', 'Set up a new login'],
  ['password', 'password', 'Save new password', 'Back', 'Set a password'],
] as const) {
  test(`nobody leaves while the new ${name} is saved`, async ({ page }) => {
    let release = (_answer: { json: unknown }) => {};
    const late = new Promise<{ json: unknown }>((resolve) => {
      release = resolve;
    });
    const server = await openRecovery(page, {
      verify: [setUp('passkey', 'password')],
      'passkey/start': [passkeyStart],
      [path]: [late],
    });
    await proveWithCode(page);
    if (name === 'password') {
      await press(page, 'Set a password');
      await page.getByLabel('New password', { exact: true }).fill(newPassword);
    }
    await press(page, save);
    await expect.poll(server.paths).toContain(path);
    await expect(page.getByRole('button', { name: leave, exact: true })).toBeDisabled();
    await expectTitle(page, title);
    release(recovered({ set_up: name }));
    await expectTitle(page, 'Your new login is ready');
  });
}

test('a reload starts again', async ({ page }) => {
  await openRecovery(page, { verify: [setUp('passkey')] });
  await proveWithCode(page);
  await expectTitle(page, 'Set up a new login');
  await page.reload();
  await expectTitle(page, 'Get back into your account');
  await expect(page).toHaveURL(/state=from-the-app/);
});

/** A browser that makes real passkeys, in place of the stub of the other tests. */
async function useVirtualAuthenticator(page: Page) {
  // The stub is on the object itself, over the browser's own function.
  await page.evaluate(() => Reflect.deleteProperty(navigator.credentials, 'create'));
  const browser = await page.context().newCDPSession(page);
  await browser.send('WebAuthn.enable');
  const { authenticatorId } = await browser.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return async () => (await browser.send('WebAuthn.getCredentials', { authenticatorId })).credentials;
}

test('the browser really creates the new passkey', async ({ page }) => {
  const server = await openRecovery(page, {
    start: [started],
    verify: [setUp('passkey')],
    'passkey/start': [
      {
        json: {
          ...passkeyStart.json,
          publicKey: {
            ...passkeyStart.json.publicKey,
            authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
          },
        },
      },
    ],
    'passkey/complete': [recovered()],
  });
  const passkeys = await useVirtualAuthenticator(page);
  await nameAccount(page);
  await choose(page, 'Email me a code');
  await page.getByRole('textbox').fill('12345678');
  await expectTitle(page, 'Set up a new login');
  expect(await passkeys()).toEqual([]);
  await press(page, 'Create a passkey');
  await expectTitle(page, 'Your new login is ready');

  const created = await passkeys();
  expect(created).toEqual([expect.objectContaining({ rpId: 'localhost', isResidentCredential: true })]);
  const id = Buffer.from(created[0]?.credentialId ?? '', 'base64').toString('base64url');
  expect(server.sent.at(-1)).toMatchObject({ path: 'passkey/complete', body: { passkey_data: { id, type: 'public-key' } } });
  await press(page, 'Log in');
  await expectLoginPage(page);
});

/** The events of the page's Passflow client. Only React's tree holds that client. */
async function recordEvents(page: Page) {
  const events: string[] = [];
  await page.exposeFunction('recordEvent', (event: string) => void events.push(event));
  await page.evaluate(() => {
    type Client = { subscribe: (subscriber: { onAuthChange: (event: string) => void }) => void };
    type Fiber = { child: Fiber | null; sibling: Fiber | null; memoizedProps?: { value?: { passflow?: Client } } };
    const { recordEvent } = window as unknown as { recordEvent: (event: string) => void };
    const root = document.getElementById('root') as unknown as Record<string, { stateNode: { current: Fiber } }>;
    const key = Object.keys(root).find((name) => name.startsWith('__reactContainer$')) ?? '';
    const waiting: (Fiber | null)[] = [root[key]?.stateNode.current ?? null];
    while (waiting.length > 0) {
      const fiber = waiting.pop();
      const client = fiber?.memoizedProps?.value?.passflow;
      if (client) return client.subscribe({ onAuthChange: recordEvent });
      if (fiber) waiting.push(fiber.sibling, fiber.child);
    }
    throw new Error('The page has no Passflow client');
  });
  return events;
}

test('a recovery logs nobody in: no token is stored and no SignIn event fires, before the login itself', async ({ page }) => {
  const answer = tokens();
  await page.route('**/auth/login', (route) => route.fulfill({ json: answer }));
  await openRecovery(page, {
    verify: [refused('error.recovery.proof.invalid', 401), setUp('password')],
    // Tokens the server never sends here: also these must not be kept.
    password: [recovered({ set_up: 'password', ...answer })],
  });
  const events = await recordEvents(page);
  await proveWithCode(page);
  await expect(page.getByRole('alert')).toHaveText('That code is wrong or no longer works.');
  await press(page, 'Continue');
  await press(page, 'Set a password');
  await page.getByLabel('New password', { exact: true }).fill(newPassword);
  await press(page, 'Save new password');
  await expectTitle(page, 'Your new login is ready');
  await press(page, 'Log in');
  await expectLoginPage(page);
  // Every JWT starts with these letters.
  expect(JSON.stringify(await page.context().storageState())).not.toContain('eyJ');
  expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain('eyJ');
  // The one event is the wrong code.
  expect(events).toEqual(['error']);

  await fillCredentials(page);
  await press(page, 'Sign In');
  await expectSignedIn(page, answer);
  expect(events).toContain('signin');
});

test('a double click on the second factor sends it once, and the recovery goes on', async ({ page }) => {
  let release = (_answer: { json: unknown }) => {};
  const answer = new Promise<{ json: unknown }>((resolve) => {
    release = resolve;
  });
  const server = await openRecovery(page, { verify: [owes({ method: 'totp' })], 'second-factor/verify': [answer] });
  await proveWithCode(page);
  await press(page, 'Authenticator app');
  await page.getByRole('textbox', { name: 'Code from your authenticator app' }).fill('123456');
  // Both clicks come before the page can draw the disabled button.
  await page.getByRole('button', { name: 'Continue', exact: true }).evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect(page.getByRole('button', { name: 'Checking…' })).toBeDisabled();
  await waitForRequestsSoFar(page);
  expect(server.paths()).toEqual(['verify', 'second-factor/verify']);
  release(setUp('passkey'));
  await expectTitle(page, 'Set up a new login');
  expect(server.paths()).toEqual(['verify', 'second-factor/verify']);
});
