import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { errorBody, expectSignedIn, jwt, tokens } from './email-verification.helpers';
import { ceremonyPath, keyButton, mailbox, mockCeremony, openKeyForm, setupKeyApp, stubKeyBrowser } from './security-keys.helpers';
import appSettings from './responses/app-settings.json';
import { passkeyPrompts } from './two-factor-passkey.helpers';

test.use({ locale: 'en-US', timezoneId: 'America/New_York' });

/**
 * One press of the mouse at the place the button has before the press. `click()` would leave out the fault these tests
 * look for: a button that moves between the press and the release. Answers how many clicks reached the button.
 */
async function pressInPlace(page: Page, button: Locator, at: 'middle' | 'top' | 'bottom' = 'middle') {
  await expect(button).toBeEnabled();
  await button.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const clicks = await button.evaluateHandle((element) => {
    const seen = { count: 0 };
    element.addEventListener('click', () => { seen.count += 1; });
    return seen;
  });
  const box = (await button.boundingBox())!;
  const y = { top: box.y + 3, middle: box.y + box.height / 2, bottom: box.y + box.height - 3 }[at];
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  // A person holds the button for longer than the page needs to redraw.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.mouse.up();
  return clicks;
}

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
    "We couldn't create your account. Check the information you entered and try again.",
  );
  await expect(input).toHaveValue(mailbox);
  expect(await passkeyPrompts(page)).toBe(0);
});

const invalidEmail = (page: Page) => page.getByText('Invalid email', { exact: true });

for (const at of ['top', 'middle'] as const) {
  test(`one press (${at}) on the passkey sign-up button with an invalid address reaches it and starts no passkey`, async ({ page }) => {
    await setupKeyApp(page, 'sign_in');
    await stubKeyBrowser(page, 'signup');
    const { starts } = await mockCeremony(page, 'signup', tokens(), 'passkey');
    await (await openKeyForm(page, 'signup')).fill('invalid');
    await expect(invalidEmail(page)).toHaveCount(0);
    const clicks = await pressInPlace(page, keyButton(page, 'signup', 'passkey'), at);

    await expect(invalidEmail(page)).toBeVisible();
    expect(await clicks.evaluate((seen) => seen.count)).toBe(1);
    expect(starts).toEqual([]);
    expect(await passkeyPrompts(page)).toBe(0);
  });

  test(`one press (${at}) on the passkey sign-in button starts it with invalid text in the field`, async ({ page }) => {
    const response = tokens();
    await setupKeyApp(page, 'sign_in');
    await stubKeyBrowser(page, 'signin');
    const { starts } = await mockCeremony(page, 'signin', response, 'passkey');
    await (await openKeyForm(page, 'signin')).fill('invalid');
    await expect(invalidEmail(page)).toHaveCount(0);
    await pressInPlace(page, keyButton(page, 'signin', 'passkey'), at);

    await expectSignedIn(page, response);
    expect(starts).toHaveLength(1);
    expect(starts[0]).not.toHaveProperty('email');
  });
}

for (const flow of ['signin', 'signup'] as const) {
  test(`one press reaches every other control of the ${flow} form with an invalid address`, async ({ page }) => {
    await setupKeyApp(page, 'sign_in');
    // Google and SSO too, so every button the form can have is on it.
    await page.route('**/app/settings', (route) => route.fulfill({ json: {
      ...appSettings, force_passwordless_login: false, pkce_enabled: false, security_keys: 'sign_in',
      auth_strategies: [...appSettings.auth_strategies, { type: 'fim', strategy: { fim_type: 'google' } }],
      connections: [{ id: 'okta-1', name: 'Acme Okta', provider: 'oidc' }],
    } }));
    const form = page.locator('form');
    const open = async () => {
      const input = await openKeyForm(page, flow);
      await input.fill('invalid');
      await expect(invalidEmail(page)).toHaveCount(0);
      // Only the click counts here, not what it starts.
      await page.evaluate(() => window.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const control = (event.target as Element).closest('button, a');
        document.documentElement.dataset.clicked = control?.getAttribute('aria-label') ?? control?.textContent ?? '';
      }, { capture: true }));
    };
    await open();
    const names = await form.locator('button:enabled, a[href]').evaluateAll((controls) =>
      controls.map((control) => control.getAttribute('aria-label') ?? control.textContent ?? ''));
    const verb = flow === 'signin' ? 'Sign In' : 'Sign Up';
    expect(names).toEqual(expect.arrayContaining([
      'Use phone', `${verb} with a Passkey`, `${verb} with a Security Key`, 'google',
      ...(flow === 'signin' ? ['Sign In with SSO', 'Sign Up'] : ['Sign In']),
    ]));
    for (const name of names) {
      for (const at of ['top', 'bottom'] as const) {
        await open();
        await pressInPlace(page, form.getByRole('button', { name, exact: true }).or(form.getByRole('link', { name, exact: true })), at);
        await expect(invalidEmail(page)).toBeVisible();
        expect.soft(await page.locator('html').getAttribute('data-clicked'), `${name}, ${at}`).toBe(name);
      }
    }
  });
}

test('leaving the email field with the keyboard or a press beside the form shows its message', async ({ page }) => {
  await setupKeyApp(page, 'sign_in');
  const input = await openKeyForm(page, 'signin');
  await input.fill('invalid');
  await page.keyboard.press('Tab');
  await expect(invalidEmail(page)).toBeVisible();

  const again = await openKeyForm(page, 'signin');
  await again.fill('invalid');
  await expect(invalidEmail(page)).toHaveCount(0);
  await page.mouse.move(5, 5);
  await page.mouse.down();
  await expect(again).not.toBeFocused();
  await expect(invalidEmail(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(invalidEmail(page)).toBeVisible();
});
