import { expect, test } from '../fixture';
import { errorBody, expectSignedIn, jwt, tokens } from './email-verification.helpers';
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
  // Leaving the field shows its message, which moves the button: press only after that, so the press reaches it.
  await input.blur();
  await expect(page.getByText('Invalid email', { exact: true })).toBeVisible();
  await keyButton(page, 'signup', 'passkey').click();

  await expect(page.getByText('Invalid email', { exact: true })).toBeVisible();
  expect(starts).toEqual([]);
  expect(await passkeyPrompts(page)).toBe(0);

  await input.fill(mailbox);
  await keyButton(page, 'signup', 'passkey').click();
  await expectSignedIn(page, response);
  expect(starts).toEqual([expect.objectContaining({ email: mailbox })]);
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

test('a taken email address stops the passkey sign-up before the prompt and stays in the field', async ({ page }) => {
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
    "We couldn't create your account. Check the information you entered and try again.",
  );
  await expect(input).toHaveValue(mailbox);
  expect(await passkeyPrompts(page)).toBe(0);
});
