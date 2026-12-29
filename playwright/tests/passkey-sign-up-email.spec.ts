import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import {
  appOrigin, codeInput, codeStep, type CredentialFlow, errorBody, expectSignedIn, jwt, password, tokens,
} from './email-verification.helpers';
import { ceremonyPath, keyButton, mailbox, mockCeremony, openKeyForm, setupKeyApp, stubKeyBrowser } from './security-keys.helpers';
import { passkeyPrompts } from './two-factor-passkey.helpers';

test.use({ locale: 'en-US', timezoneId: 'America/New_York' });

test('a passkey sign-up sends the typed email address', async ({ page }) => {
  const response = tokens();
  await setupKeyApp(page, 'sign_in');
  await stubKeyBrowser(page, 'signup');
  const { starts, completes } = await mockCeremony(page, 'signup', response, 'passkey');
  await (await openKeyForm(page, 'signup')).fill(mailbox);
  await keyButton(page, 'signup', 'passkey').click();

  await expectSignedIn(page, response);
  expect(starts).toHaveLength(1);
  expect(starts[0]).toMatchObject({ email: mailbox });
  expect(completes).toHaveLength(1);
});

test('a passkey sign-up with an empty email field sends no email', async ({ page }) => {
  const response = tokens();
  await setupKeyApp(page, 'sign_in');
  await stubKeyBrowser(page, 'signup');
  const { starts } = await mockCeremony(page, 'signup', response, 'passkey');
  await openKeyForm(page, 'signup');
  await keyButton(page, 'signup', 'passkey').click();

  await expectSignedIn(page, response);
  expect(starts).toHaveLength(1);
  expect(starts[0]).not.toHaveProperty('email');
});

test('a passkey sign-up starts only after an invalid email address is corrected', async ({ page }) => {
  const response = tokens();
  await setupKeyApp(page, 'sign_in');
  await stubKeyBrowser(page, 'signup');
  const { starts } = await mockCeremony(page, 'signup', response, 'passkey');
  const input = await openKeyForm(page, 'signup');
  await input.fill('invalid');
  await keyButton(page, 'signup', 'passkey').click();

  await expect(page.getByText('Invalid email', { exact: true })).toBeVisible();
  expect(starts).toEqual([]);
  expect(await passkeyPrompts(page)).toBe(0);

  await input.fill(mailbox);
  await keyButton(page, 'signup', 'passkey').click();
  await expectSignedIn(page, response);
  expect(starts).toEqual([expect.objectContaining({ email: mailbox })]);
});

test('a passkey sign-up refuses a value with "@" that is not an email address', async ({ page }) => {
  const response = tokens();
  await setupKeyApp(page, 'sign_in', { username: true });
  await stubKeyBrowser(page, 'signup');
  const { starts } = await mockCeremony(page, 'signup', response, 'passkey');
  const input = await openKeyForm(page, 'signup', '', 'Email or username');
  await input.fill('jane@example');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await keyButton(page, 'signup', 'passkey').click();

  await expect(page.getByText('Invalid email', { exact: true })).toBeVisible();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(starts).toEqual([]);
  expect(await passkeyPrompts(page)).toBe(0);
  // The password button has its own checks.
  await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeEnabled();

  await input.fill(mailbox);
  await expect(page.getByText('Invalid email', { exact: true })).toHaveCount(0);
  await keyButton(page, 'signup', 'passkey').click();
  await expectSignedIn(page, response);
  expect(starts).toEqual([expect.objectContaining({ email: mailbox })]);
});

test('a passkey press that leaves the focus in an invalid email field shows its message', async ({ page }) => {
  await setupKeyApp(page, 'sign_in');
  await stubKeyBrowser(page, 'signup');
  const { starts } = await mockCeremony(page, 'signup', tokens(), 'passkey');
  const input = await openKeyForm(page, 'signup');
  await input.fill('invalid');
  await keyButton(page, 'signup', 'passkey').dispatchEvent('click');

  await expect(input).toBeFocused();
  await expect(page.getByText('Invalid email', { exact: true })).toBeVisible();
  expect(starts).toEqual([]);
  expect(await passkeyPrompts(page)).toBe(0);
});

test('a passkey sign-up does not send a username as an email', async ({ page }) => {
  const response = tokens();
  await setupKeyApp(page, 'sign_in', { username: true });
  await stubKeyBrowser(page, 'signup');
  const { starts } = await mockCeremony(page, 'signup', response, 'passkey');
  await (await openKeyForm(page, 'signup', '', 'Email or username')).fill('key-owner');
  await keyButton(page, 'signup', 'passkey').click();

  await expectSignedIn(page, response);
  expect(starts).toHaveLength(1);
  expect(starts[0]).not.toHaveProperty('email');
});

test('an invited passkey sign-up sends the typed email address with the invitation', async ({ page }) => {
  const invite = jwt({ type: 'invite', tenant_name: 'Keys', inviter_name: 'Alex' });
  const response = tokens();
  await setupKeyApp(page, 'sign_in');
  await stubKeyBrowser(page, 'signup');
  const { starts } = await mockCeremony(page, 'signup', response, 'passkey');
  await (await openKeyForm(page, 'signup', '?invite_token=' + invite)).fill(mailbox);
  await keyButton(page, 'signup', 'passkey').click();

  await expect.poll(() => starts.length).toBe(1);
  expect(starts[0]).toMatchObject({ email: mailbox, invite_token: invite });
});

test('a passkey sign-up sends no address once the passwordless toggle has hidden its field', async ({ page }) => {
  const response = tokens();
  await setupKeyApp(page, 'sign_in');
  await stubKeyBrowser(page, 'signup');
  const { starts } = await mockCeremony(page, 'signup', response, 'passkey');
  const input = await openKeyForm(page, 'signup');
  await input.fill(mailbox);
  await page.getByText('Passwordless experience', { exact: true }).click();
  await expect(input).toHaveCount(0);
  await keyButton(page, 'signup', 'passkey').click();

  await expectSignedIn(page, response);
  expect(starts).toHaveLength(1);
  expect(starts[0]).not.toHaveProperty('email');
});

test('a passkey sign-in ignores an invalid value in the email field', async ({ page }) => {
  const response = tokens();
  await setupKeyApp(page, 'sign_in');
  await stubKeyBrowser(page, 'signin');
  const { starts } = await mockCeremony(page, 'signin', response, 'passkey');
  const input = await openKeyForm(page, 'signin');
  await input.fill('invalid');
  // Leaving the field shows its message, which moves the button: press only after that, so the press reaches it.
  await input.blur();
  await expect(page.getByText('Invalid email', { exact: true })).toBeVisible();
  await keyButton(page, 'signin', 'passkey').click();

  await expectSignedIn(page, response);
  expect(starts).toHaveLength(1);
  expect(starts[0]).not.toHaveProperty('email');
});

test('a refused email address stops the passkey sign-up before the prompt and stays in the field', async ({ page }) => {
  await setupKeyApp(page, 'sign_in');
  await stubKeyBrowser(page, 'signup');
  await mockCeremony(page, 'signup', tokens(), 'passkey');
  const path = ceremonyPath('signup', 'passkey') + '/start';
  await page.route('**' + path, (route) => route.fulfill({
    status: 409, json: errorBody('error.passkey.user.id.is.already.registered', 'Private account detail', 409, path),
  }));
  const input = await openKeyForm(page, 'signup');
  await input.fill(mailbox);
  const start = page.waitForRequest('**' + path);
  await keyButton(page, 'signup', 'passkey').click();

  expect((await start).postDataJSON()).toMatchObject({ email: mailbox });
  await expect(page.locator('form').getByRole('alert')).toHaveText(
    'An account with this email already exists.',
  );
  await expect(input).toHaveValue(mailbox);
  expect(await passkeyPrompts(page)).toBe(0);
});

/** Opens a page that offers only the passkey button. The caller checks the email field: some apps show none. */
const openPasskeyView = async (page: Page, flow: CredentialFlow, query = '') => {
  await page.goto(`${appOrigin}/web/${flow}${query}`);
  await expect(keyButton(page, flow, 'passkey')).toBeVisible();
  return page.getByLabel('Email', { exact: true });
};

const switchToPasskeyView = async (page: Page) => {
  await page.getByText('Passwordless experience', { exact: true }).click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  return page.getByLabel('Email', { exact: true });
};

test.describe('an app that needs a proven email', () => {
  test('a passkey-only sign-up asks for the email address before it starts', async ({ page }) => {
    const response = tokens();
    await setupKeyApp(page, undefined, { passkeyOnly: true, provenEmail: true });
    await stubKeyBrowser(page, 'signup');
    const { starts, completes } = await mockCeremony(page, 'signup', response, 'passkey');
    const input = await openPasskeyView(page, 'signup');
    await expect(input).toBeVisible();
    await expect(input).not.toBeFocused();

    await keyButton(page, 'signup', 'passkey').click();
    await expect(page.getByText('Email is required', { exact: true })).toBeVisible();
    expect(starts).toEqual([]);
    expect(await passkeyPrompts(page)).toBe(0);

    await input.fill('jane');
    await keyButton(page, 'signup', 'passkey').click();
    await expect(page.getByText('Invalid email', { exact: true })).toBeVisible();
    expect(starts).toEqual([]);
    expect(await passkeyPrompts(page)).toBe(0);

    await input.fill(mailbox);
    await keyButton(page, 'signup', 'passkey').click();
    await expectSignedIn(page, response);
    expect(starts).toEqual([expect.objectContaining({ email: mailbox })]);
    expect(completes).toHaveLength(1);
  });

  test('a passkey sign-up answered with an emailed code signs in with that code', async ({ page }) => {
    const response = tokens();
    await setupKeyApp(page, undefined, { passkeyOnly: true, provenEmail: true });
    await stubKeyBrowser(page, 'signup');
    const { starts } = await mockCeremony(page, 'signup', codeStep('passkey-challenge'), 'passkey');
    await page.route('**/auth/validate', (route) => route.fulfill({ json: response }));
    const input = await openPasskeyView(page, 'signup');
    await expect(input).toBeVisible();
    await input.fill(mailbox);
    await keyButton(page, 'signup', 'passkey').click();

    await expect(codeInput(page)).toBeVisible();
    expect(starts).toEqual([expect.objectContaining({ email: mailbox })]);
    const validation = page.waitForRequest('**/auth/validate');
    await codeInput(page).fill('123456');
    expect((await validation).postDataJSON()).toMatchObject({ challenge_id: 'passkey-challenge', otp: '123456' });
    await expectSignedIn(page, response);
  });

  for (const app of ['passkey-only', 'password'] as const) {
    test(`Enter in the email field starts the passkey sign-up on a ${app} app`, async ({ page }) => {
      const response = tokens();
      const registers: string[] = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === '/auth/register') registers.push(request.url());
      });
      await setupKeyApp(page, undefined, { passkeyOnly: app === 'passkey-only', provenEmail: true });
      await stubKeyBrowser(page, 'signup');
      const { starts } = await mockCeremony(page, 'signup', response, 'passkey');
      let input = await openPasskeyView(page, 'signup');
      if (app === 'password') input = await switchToPasskeyView(page);
      await expect(input).toBeVisible();
      await input.fill(mailbox);
      await input.press('Enter');

      await expectSignedIn(page, response);
      expect(starts).toEqual([expect.objectContaining({ email: mailbox })]);
      expect(registers).toEqual([]);
    });
  }

  test('the passwordless toggle keeps a required email field', async ({ page }) => {
    await setupKeyApp(page, undefined, { provenEmail: true });
    await stubKeyBrowser(page, 'signup');
    const { starts } = await mockCeremony(page, 'signup', tokens(), 'passkey');
    await openKeyForm(page, 'signup');
    await expect(await switchToPasskeyView(page)).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Passwordless experience' })).toBeFocused();
    await keyButton(page, 'signup', 'passkey').click();

    await expect(page.getByText('Email is required', { exact: true })).toBeVisible();
    expect(starts).toEqual([]);
    expect(await passkeyPrompts(page)).toBe(0);
  });

  test('a passkey press on the email and password form needs the email address', async ({ page }) => {
    await setupKeyApp(page, undefined, { provenEmail: true });
    await stubKeyBrowser(page, 'signup');
    const { starts } = await mockCeremony(page, 'signup', tokens(), 'passkey');
    await openKeyForm(page, 'signup');
    await keyButton(page, 'signup', 'passkey').click();

    await expect(page.getByText('Email is required', { exact: true })).toBeVisible();
    expect(starts).toEqual([]);
    expect(await passkeyPrompts(page)).toBe(0);
  });

  for (const identity of ['username', 'phone'] as const) {
    test(`a passkey press on the ${identity} form opens the email field first`, async ({ page }) => {
      const usernameOnly = identity === 'username';
      await setupKeyApp(page, undefined, { passkeyOnly: usernameOnly, username: usernameOnly, provenEmail: true });
      await stubKeyBrowser(page, 'signup');
      const { starts } = await mockCeremony(page, 'signup', tokens(), 'passkey');
      if (usernameOnly) {
        await (await openKeyForm(page, 'signup', '', 'Username')).fill('key-owner');
      } else {
        await openKeyForm(page, 'signup');
        await page.getByRole('button', { name: 'Use phone', exact: true }).click();
      }
      const input = page.getByLabel('Email', { exact: true });
      await expect(input).toHaveCount(0);
      await keyButton(page, 'signup', 'passkey').click();

      await expect(input).toBeFocused();
      await expect(input).toHaveValue('');
      await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
      expect(starts).toEqual([]);
      expect(await passkeyPrompts(page)).toBe(0);
    });
  }

  test('an invited passkey sign-up may leave the email field empty, but not half-typed', async ({ page }) => {
    const invite = jwt({ type: 'invite', tenant_name: 'Keys', inviter_name: 'Alex' });
    await setupKeyApp(page, undefined, { passkeyOnly: true, provenEmail: true });
    await stubKeyBrowser(page, 'signup');
    const { starts } = await mockCeremony(page, 'signup', tokens(), 'passkey');
    const input = await openPasskeyView(page, 'signup', '?invite_token=' + invite);
    await expect(input).toBeVisible();
    await input.fill('jane');
    await keyButton(page, 'signup', 'passkey').click();
    await expect(page.getByText('Invalid email', { exact: true })).toBeVisible();
    expect(starts).toEqual([]);
    expect(await passkeyPrompts(page)).toBe(0);

    await input.fill('');
    await keyButton(page, 'signup', 'passkey').click();
    await expect.poll(() => starts.length).toBe(1);
    expect(starts[0]).toMatchObject({ invite_token: invite });
    expect(starts[0]).not.toHaveProperty('email');
  });

  test('an invited passkey sign-up the server refuses without an email address goes on once it is typed', async ({ page }) => {
    const invite = jwt({ type: 'invite', tenant_name: 'Keys', inviter_name: 'Alex' });
    const message = 'This service requires an email address to register.';
    const path = ceremonyPath('signup', 'passkey') + '/start';
    const response = tokens();
    await setupKeyApp(page, undefined, { passkeyOnly: true, provenEmail: true });
    await stubKeyBrowser(page, 'signup');
    const { starts, completes } = await mockCeremony(page, 'signup', response, 'passkey');
    // Only the first start is refused; the next one reaches the ceremony above.
    await page.route('**' + path, (route) => route.fulfill({
      status: 403, json: errorBody('error.registration.email.required', message, 403, path),
    }), { times: 1 });
    const input = await openPasskeyView(page, 'signup', '?invite_token=' + invite);
    await expect(input).toHaveValue('');
    const refused = page.waitForRequest('**' + path);
    await keyButton(page, 'signup', 'passkey').click();

    expect((await refused).postDataJSON()).not.toHaveProperty('email');
    await expect(page.locator('form').getByRole('alert')).toHaveText(message);
    expect(await passkeyPrompts(page)).toBe(0);

    await input.fill(mailbox);
    await keyButton(page, 'signup', 'passkey').click();
    await expectSignedIn(page, response);
    expect(starts).toEqual([expect.objectContaining({ email: mailbox, invite_token: invite })]);
    expect(completes).toHaveLength(1);
  });

  test('a passkey-only sign-in shows no email field', async ({ page }) => {
    await setupKeyApp(page, undefined, { passkeyOnly: true, provenEmail: true });
    await expect(await openPasskeyView(page, 'signin')).toHaveCount(0);
  });
});

test('a passkey-only sign-up shows and sends no email when the app needs none', async ({ page }) => {
  const response = tokens();
  await setupKeyApp(page, undefined, { passkeyOnly: true });
  await stubKeyBrowser(page, 'signup');
  const { starts } = await mockCeremony(page, 'signup', response, 'passkey');
  await expect(await openPasskeyView(page, 'signup')).toHaveCount(0);
  await keyButton(page, 'signup', 'passkey').click();

  await expectSignedIn(page, response);
  expect(starts).toHaveLength(1);
  expect(starts[0]).not.toHaveProperty('email');
});
