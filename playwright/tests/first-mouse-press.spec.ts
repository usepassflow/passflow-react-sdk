import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { endpointFor, expectSignedIn, password, tokens } from './email-verification.helpers';
import appSettings from './responses/app-settings.json';
import { keyButton, mailbox, mockCeremony, openKeyForm, setupKeyApp, stubKeyBrowser } from './security-keys.helpers';
import { okta } from './sso.helpers';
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

const invalidEmail = (page: Page) => page.getByText('Invalid email', { exact: true });

for (const at of ['top', 'middle'] as const) {
  test(`one press (${at}) on the passkey sign-up button reaches it with an invalid address in the field`, async ({ page }) => {
    await setupKeyApp(page, 'sign_in');
    // A closed prompt keeps the page in place, so the click can be counted after it.
    await stubKeyBrowser(page, 'signup', true);
    await mockCeremony(page, 'signup', tokens(), 'passkey');
    await (await openKeyForm(page, 'signup')).fill('invalid');
    await expect(invalidEmail(page)).toHaveCount(0);
    const clicks = await pressInPlace(page, keyButton(page, 'signup', 'passkey'), at);

    await expect(invalidEmail(page)).toBeVisible();
    expect(await clicks.evaluate((seen) => seen.count)).toBe(1);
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
    // It opens the form twice for each control.
    test.slow();
    await setupKeyApp(page, 'sign_in');
    // Google and SSO too, so every button the form can have is on it.
    await page.route('**/app/settings', (route) => route.fulfill({ json: {
      ...appSettings, force_passwordless_login: false, pkce_enabled: false, security_keys: 'sign_in',
      auth_strategies: [...appSettings.auth_strategies, { type: 'fim', strategy: { fim_type: 'google' } }],
      sso: { enabled: true, only: false, connections: [okta] },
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
      'Use phone', `${verb} with a Passkey`, `${verb} with a Security Key`, 'Google',
      ...(flow === 'signin' ? ['Okta', 'Sign Up'] : ['Sign In']),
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

for (const flow of ['signin', 'signup'] as const) {
  for (const kind of ['passwordless', 'security key'] as const) {
    /** Opens the form and counts the requests that the button starts. */
    const open = async (page: Page) => {
      await setupKeyApp(page, 'sign_in');
      await stubKeyBrowser(page, flow, true);
      const { starts } = await mockCeremony(page, flow, tokens());
      await page.route('**/auth/passwordless/start', (route) => {
        starts.push(route.request().postDataJSON());
        return route.fulfill({ status: 500, json: {} });
      });
      const verb = flow === 'signin' ? 'Sign In' : 'Sign Up';
      const button = (label: string) =>
        kind === 'security key' ? keyButton(page, flow) : page.getByRole('button', { name: `${verb} with ${label}`, exact: true });
      return { starts, button, input: await openKeyForm(page, flow) };
    };

    // The click event alone, as a touch browser can send it: the focus stays in the field.
    test(`a ${kind} ${flow} press that leaves the focus in an invalid email field shows its message`, async ({ page }) => {
      const { starts, button, input } = await open(page);
      const press = button('email link');
      await expect(press).toBeDisabled();
      await input.pressSequentially('invalid');
      await expect(invalidEmail(page)).toHaveCount(0);
      await press.dispatchEvent('click');

      await expect(input).toBeFocused();
      await expect(invalidEmail(page)).toBeVisible();
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(starts).toEqual([]);
      expect(await passkeyPrompts(page)).toBe(0);

      await input.pressSequentially('@');
      await expect(invalidEmail(page)).toHaveCount(0);
      await input.fill(mailbox);
      await press.dispatchEvent('click');
      await expect.poll(() => starts).toEqual([expect.objectContaining({ email: mailbox })]);
    });

    test(`a ${kind} ${flow} press that leaves the focus in an invalid phone field shows its message`, async ({ page }) => {
      const { starts, button } = await open(page);
      await page.getByRole('button', { name: 'Use phone' }).click();
      const input = page.getByLabel('Phone number', { exact: true });
      const press = button('SMS code');
      await expect(press).toBeDisabled();
      await input.fill('');
      await input.pressSequentially('+1415');
      await press.dispatchEvent('click');

      await expect(input).toBeFocused();
      await expect(page.getByText('Invalid phone number', { exact: true })).toBeVisible();
      expect(starts).toEqual([]);
      expect(await passkeyPrompts(page)).toBe(0);
    });
  }
}

for (const flow of ['signin', 'signup'] as const) {
  for (const value of ['key-owner', 'jane@example']) {
    test(`a passwordless ${flow} press takes no username: ${value}`, async ({ page }) => {
      await setupKeyApp(page, 'sign_in', { username: true });
      const starts: Record<string, unknown>[] = [];
      await page.route('**/auth/passwordless/start', (route) => {
        starts.push(route.request().postDataJSON());
        return route.fulfill({ status: 500, json: {} });
      });
      const input = await openKeyForm(page, flow, '', 'Email or username');
      await page.getByLabel('Password', { exact: true }).fill(password);
      await input.fill(value);
      const verb = flow === 'signin' ? 'Sign In' : 'Sign Up';
      const press = page.getByRole('button', { name: `${verb} with email link`, exact: true });
      await press.dispatchEvent('click');

      await expect(invalidEmail(page)).toBeVisible();
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(starts).toEqual([]);
      // The other buttons still take a username.
      await expect(page.getByRole('button', { name: verb, exact: true })).toBeEnabled();
      await expect(keyButton(page, flow)).toBeEnabled();

      // Spaces around a valid address are not part of it.
      await input.fill(` ${mailbox} `);
      await expect(invalidEmail(page)).toHaveCount(0);
      await press.click();
      await expect.poll(() => starts).toEqual([expect.objectContaining({ email: mailbox })]);
    });
  }
}

for (const flow of ['signin', 'signup'] as const) {
  for (const kind of ['password', 'security key'] as const) {
    test(`a ${kind} ${flow} sends an email typed with spaces around it as the email`, async ({ page }) => {
      await setupKeyApp(page, 'sign_in', { username: true });
      await stubKeyBrowser(page, flow, true);
      const { starts } = await mockCeremony(page, flow, tokens());
      await page.route(`**${endpointFor(flow)}`, (route) => {
        const body = route.request().postDataJSON();
        starts.push(flow === 'signup' ? body.user : body);
        return route.fulfill({ status: 500, json: {} });
      });
      const input = await openKeyForm(page, flow, '', 'Email or username');
      await input.fill(` ${mailbox} `);
      const typedPassword = ` ${password} `;
      await page.getByLabel('Password', { exact: true }).fill(typedPassword);
      await (kind === 'security key'
        ? keyButton(page, flow)
        : page.getByRole('button', { name: flow === 'signin' ? 'Sign In' : 'Sign Up', exact: true })).click();

      await expect.poll(() => starts).toHaveLength(1);
      expect(starts[0]).toMatchObject({ email: mailbox, ...(kind === 'password' && { password: typedPassword }) });
      expect(starts[0]).not.toHaveProperty('username');
    });
  }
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

test('a press that becomes the drag of a link shows the message when the link is dropped', async ({ page }) => {
  await setupKeyApp(page, 'sign_in');
  await (await openKeyForm(page, 'signin')).fill('invalid');
  await page.evaluate(() => document.addEventListener('dragstart', () => { document.documentElement.dataset.dragged = 'yes'; }));
  const link = page.locator('form').getByRole('link', { name: 'Sign Up', exact: true });
  await link.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const box = (await link.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(5, 5, { steps: 5 });
  await expect(page.locator('html')).toHaveAttribute('data-dragged', 'yes');
  await expect(invalidEmail(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(invalidEmail(page)).toBeVisible();
});
