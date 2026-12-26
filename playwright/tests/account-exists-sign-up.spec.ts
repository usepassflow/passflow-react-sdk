import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import {
  appOrigin, codeInput, codeStep, errorBody, jwt, password, setupEmailFlow, stopClock, submitCredentials, successUrl, tokens,
  waitForResend,
} from './email-verification.helpers';
import { ceremonyPath, keyButton, mailbox, mockCeremony, openKeyForm, setupKeyApp, stubKeyBrowser } from './security-keys.helpers';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

test.use({ locale: 'en-US', timezoneId: 'America/New_York' });

const emailExists = 'An account with this email already exists.';
const emailTaken = 'error.api.email.taken';
const registered = 'error.passkey.user.id.is.already.registered';
const invite = jwt({ type: 'invite', tenant_name: 'Keys', inviter_name: 'Alex' });
const search = `?invite_token=${invite}&redirect_url=${encodeURIComponent(successUrl)}`;

const refuse = (page: Page, path: string, id: string) =>
  page.route(`**${path}`, (route) =>
    route.fulfill({ status: 409, json: errorBody(id, 'Private account detail', 409, path) }));

const signInInstead = (page: Page) => page.getByRole('link', { name: 'Sign in instead', exact: true });

/** The text and its link show on the sign-up form, and the link goes where the footer link goes. */
const expectAccountExists = async (page: Page, message: string) => {
  await expect(page.getByRole('alert')).toHaveText(message);
  await expect(page.getByText('Private account detail')).toHaveCount(0);
  const footerHref = await page.getByRole('link', { name: 'Sign In', exact: true }).getAttribute('href');
  await expect(signInInstead(page)).toHaveAttribute('href', footerHref ?? 'no footer link');

  await signInInstead(page).click();
  await expect(page).toHaveURL((url) => url.pathname === '/web/signin');
  const params = new URL(page.url()).searchParams;
  expect(params.get('invite_token')).toBe(invite);
  expect(params.get('redirect_url')).toBe(successUrl);
  await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
  await expect(page.getByText(message, { exact: true })).toHaveCount(0);
};

test('a password sign-up says that the account exists and links to sign-in', async ({ page }) => {
  await setupEmailFlow(page);
  await refuse(page, '/auth/register', emailTaken);
  await submitCredentials(page, 'signup', search);
  await expectAccountExists(page, emailExists);
});

for (const kind of ['passkey', 'webauthn'] as const) {
  for (const step of ['start', 'complete'] as const) {
    test(`a ${kind} sign-up refused at ${step} says that the account exists`, async ({ page }) => {
      await setupKeyApp(page, 'sign_in');
      await stubKeyBrowser(page, 'signup');
      await mockCeremony(page, 'signup', tokens(), kind);
      await refuse(page, `${ceremonyPath('signup', kind)}/${step}`, registered);
      await (await openKeyForm(page, 'signup', search)).fill(mailbox);
      await keyButton(page, 'signup', kind).click();
      await expectAccountExists(page, emailExists);
    });
  }
}

test('a security-key sign-up with a username names the username', async ({ page }) => {
  await setupKeyApp(page, 'sign_in', { username: true });
  await stubKeyBrowser(page, 'signup');
  await mockCeremony(page, 'signup', tokens());
  await refuse(page, `${ceremonyPath('signup')}/start`, registered);
  await (await openKeyForm(page, 'signup', search, 'Email or username')).fill('key-owner');
  await keyButton(page, 'signup').click();
  await expectAccountExists(page, 'An account with this username already exists.');
});

test('a sign-up code refused because the account exists returns to the form with the link', async ({ page }) => {
  await setupEmailFlow(page);
  await page.route('**/auth/register', (route) => route.fulfill({ json: codeStep() }));
  await refuse(page, '/auth/validate', emailTaken);
  await submitCredentials(page, 'signup', search);
  await codeInput(page).fill('123456');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(codeInput(page)).toHaveCount(0);
  await expectAccountExists(page, emailExists);
});

test('a resend refused because the account exists returns to the form with the link', async ({ page }) => {
  await stopClock(page);
  await setupEmailFlow(page);
  let attempts = 0;
  await page.route('**/auth/register', (route) => {
    attempts += 1;
    return attempts === 1
      ? route.fulfill({ json: codeStep() })
      : route.fulfill({ status: 409, json: errorBody(emailTaken, 'Private account detail', 409, '/auth/register') });
  });
  await submitCredentials(page, 'signup', search);
  await (await waitForResend(page)).click();
  await expect(codeInput(page)).toHaveCount(0);
  await expectAccountExists(page, emailExists);
});

for (const identity of ['email', 'username', 'phone'] as const) {
  test(`editing the ${identity} clears the text and its link`, async ({ page }) => {
    await setupKeyApp(page, 'sign_in', { username: identity === 'username' });
    await stubKeyBrowser(page, 'signup');
    await mockCeremony(page, 'signup', tokens());
    await refuse(page, `${ceremonyPath('signup')}/start`, registered);
    let input = await openKeyForm(page, 'signup', '', identity === 'username' ? 'Email or username' : 'Email');
    if (identity === 'phone') {
      await page.getByRole('button', { name: 'Use phone' }).click();
      input = page.getByLabel('Phone number', { exact: true });
      await input.fill('');
      await input.pressSequentially('+14155552671');
    } else {
      await input.fill(identity === 'email' ? mailbox : 'key-owner');
    }
    const typedPassword = page.getByLabel('Password', { exact: true });
    await typedPassword.fill(password);
    await keyButton(page, 'signup').click();
    await expect(signInInstead(page)).toBeVisible();
    // The error came to a form that was open already.
    await expect(signInInstead(page)).not.toBeFocused();
    await typedPassword.fill(`${password}1`);
    await expect(signInInstead(page)).toBeVisible();

    // The middle of the field is past its text, so the caret goes to the end. "End" does not move it on macOS.
    await input.click();
    await input.press('Backspace');
    await expect(signInInstead(page)).toHaveCount(0);
    await expect(page.getByText(/already exists/)).toHaveCount(0);
    await expect(input).not.toHaveValue('');
    await expect(typedPassword).toHaveValue(`${password}1`);
  });
}

test('editing the email keeps another form error', async ({ page }) => {
  await setupEmailFlow(page);
  await refuse(page, '/auth/register', 'error.unlisted');
  await submitCredentials(page, 'signup');
  const general = "We couldn't create your account. Check the information you entered and try again.";
  await expect(page.getByRole('alert')).toHaveText(general);
  await page.getByLabel('Email', { exact: true }).fill('other@example.com');
  await expect(page.getByRole('alert')).toHaveText(general);
});

test('after a refused code the focus is on the link, which is described by the message', async ({ page }) => {
  await setupEmailFlow(page);
  await page.route('**/auth/register', (route) => route.fulfill({ json: codeStep() }));
  await refuse(page, '/auth/validate', emailTaken);
  await submitCredentials(page, 'signup');
  await codeInput(page).fill('123456');
  await expect(signInInstead(page)).toBeFocused();
  await expect(signInInstead(page)).toHaveAccessibleDescription(emailExists);
});

test('a sign-in refused with the same id does not say that the account exists', async ({ page }) => {
  await setupEmailFlow(page);
  await refuse(page, '/auth/login', emailTaken);
  await submitCredentials(page, 'signin');
  await expect(page.getByRole('alert')).toHaveText("We couldn't sign you in. Check your details and try again.");
  await expect(signInInstead(page)).toHaveCount(0);
  await expect(page).toHaveURL(`${appOrigin}/web/signin`);
});

for (const width of [715, 320]) {
  test(`LoginScreen · AccountExists · shows the link beside the message at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('http://localhost:6107/iframe.html?id=components-loginscreen--account-exists&viewMode=story&globals=a11y.manual:!true');
    await waitForStoryRendered(page);
    await expect(page.getByRole('alert')).toHaveText(emailExists);
    await expect(signInInstead(page)).toBeVisible();
    await expect(signInInstead(page)).toHaveAttribute('href', '/signin?invite_token=invitation');
    await expect(page.getByLabel('Email', { exact: true })).not.toHaveAttribute('aria-invalid', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect((await auditStory(page)).violations).toEqual([]);
  });
}
