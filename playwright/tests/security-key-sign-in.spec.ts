import { expect, test } from '../fixture';
import { appOrigin, errorBody, expectSignedIn, jwt, tokens } from './email-verification.helpers';
import { factorChallenge, factorPaths, onFactorPost, onState } from './enrollment-contract.helpers';
import { ceremonyPath, keyButton, mailbox, mockCeremony, openKeyForm, setupKeyApp, stubKeyBrowser } from './security-keys.helpers';
import { callback, expectAtRelyingParty, mockHostedParent, parent } from './two-factor-parent.helpers';

test.use({ locale: 'en-US', timezoneId: 'America/New_York' });

for (const flow of ['signin', 'signup'] as const) {
  const message = flow === 'signin'
    ? "We couldn't complete security key sign-in. Try again or use another sign-in method."
    : "We couldn't create your account with a security key. Try again or choose another method.";
  for (const [setting, passkeys, visible] of [
    ['sign_in', true, true], ['sign_in', false, false], ['off', true, false],
    ['second_factor', true, false], [undefined, true, false],
  ] as const) {
    test(`REQ-2 ${flow} security_keys=${setting}, passkeys=${passkeys}: button visible=${visible}`, async ({ page }) => {
      await setupKeyApp(page, setting, { passkeys });
      await openKeyForm(page, flow);
      if (visible) {
        await expect(keyButton(page, flow)).toBeVisible();
        await expect(keyButton(page, flow)).toBeDisabled();
      } else {
        await expect(keyButton(page, flow)).toHaveCount(0);
      }
    });
  }

  test(`REQ-2 ${flow} validates the identifier before starting and signs in with only the typed email`, async ({ page }) => {
    const response = tokens();
    await setupKeyApp(page, 'sign_in');
    await stubKeyBrowser(page, flow);
    const { starts, completes } = await mockCeremony(page, flow, response);
    const input = await openKeyForm(page, flow);
    await input.fill('invalid');
    await keyButton(page, flow).click();
    await expect(page.getByText('Invalid email', { exact: true })).toBeVisible();
    expect(starts).toEqual([]);
    await input.fill(mailbox);
    await keyButton(page, flow).click();
    await expectSignedIn(page, response);
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ email: mailbox, relying_party_id: expect.any(String), scopes: expect.any(Array) });
    for (const field of ['phone', 'username', 'user_id', 'password']) expect(starts[0]).not.toHaveProperty(field);
    expect(completes).toHaveLength(1);
  });

  test(`REQ-2 ${flow} offers no security key in a discoverable-only app`, async ({ page }) => {
    await setupKeyApp(page, 'sign_in', { passkeyOnly: true });
    await page.goto(appOrigin + '/web/' + flow);
    await expect(keyButton(page, flow, 'passkey')).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(keyButton(page, flow)).toHaveCount(0);
  });

  test(`REQ-2 ${flow} preserves the passkey ceremony's RP, scopes and registration context`, async ({ page }) => {
    const invite = jwt({ type: 'invite', tenant_name: 'Keys', inviter_name: 'Alex' });
    await setupKeyApp(page, 'sign_in');
    await stubKeyBrowser(page, flow, true);
    const passkey = await mockCeremony(page, flow, {}, 'passkey');
    const security = await mockCeremony(page, flow, {});
    await (await openKeyForm(page, flow, '?invite_token=' + invite)).fill(mailbox);

    await keyButton(page, flow, 'passkey').click();
    await expect(page.getByRole('alert')).toBeVisible();
    const button = keyButton(page, flow);
    await button.click();
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(button).toBeEnabled();
    expect(passkey.starts).toHaveLength(1);
    expect(security.starts).toHaveLength(1);
    const original = passkey.starts[0]!;
    const withKey = security.starts[0]!;
    expect(withKey).toMatchObject({ email: mailbox, invite_token: invite });
    for (const field of ['relying_party_id', 'scopes', 'redirect_url', 'create_tenant']) {
      expect(withKey[field], field).toEqual(original[field]);
    }
    expect(security.completes).toHaveLength(0);
  });

  for (const identity of ['phone', 'username'] as const) {
    test(`REQ-2 ${flow} sends only the selected ${identity} with the invitation`, async ({ page }) => {
      const invite = jwt({ type: 'invite', tenant_name: 'Keys', inviter_name: 'Alex' });
      await setupKeyApp(page, 'sign_in', { username: identity === 'username' });
      await stubKeyBrowser(page, flow, true);
      const { starts } = await mockCeremony(page, flow, {});
      const input = await openKeyForm(page, flow, '?invite_token=' + invite, identity === 'username' ? 'Email or username' : 'Email');
      const value = identity === 'phone' ? '+14155552671' : 'key-owner';
      if (identity === 'phone') {
        await input.fill(mailbox);
        await page.getByRole('button', { name: 'Use phone' }).click();
        const phone = page.getByLabel('Phone number', { exact: true });
        await phone.fill('');
        await phone.pressSequentially(value);
        await expect.poll(async () => (await phone.inputValue()).replace(/\D/g, '')).toBe(value.slice(1));
      } else {
        await input.fill(value);
      }
      await keyButton(page, flow).click();
      await expect(page.getByRole('alert')).toHaveText(message);
      expect(starts).toHaveLength(1);
      expect(starts[0]).toMatchObject({ [identity]: value, invite_token: invite });
      for (const other of ['email', 'user_id', identity === 'phone' ? 'username' : 'phone']) {
        expect(starts[0]).not.toHaveProperty(other);
      }
    });
  }

  test(`REQ-2 ${flow} waits for the second factor rather than completing sign-in`, async ({ page }) => {
    await setupKeyApp(page, 'sign_in');
    await stubKeyBrowser(page, flow);
    await mockCeremony(page, flow, { tfa_token: 'key-factor', requires_2fa: true });
    await onState(page, (route) => route.fulfill({ json: { enrollment: 'verify', totp_digits: 6 } }));
    await onFactorPost(page, factorPaths.challenge, (route) => route.fulfill({ json: factorChallenge() }));
    await (await openKeyForm(page, flow)).fill(mailbox);
    await keyButton(page, flow).click();
    await expect(page).toHaveURL(/\/web\/two-factor-verify(?:\?|$)/);
  });

  test(`REQ-2 ${flow} permits an explicit retry after a rejected credential`, async ({ page }) => {
    const response = tokens();
    await setupKeyApp(page, 'sign_in');
    await stubKeyBrowser(page, flow);
    const { starts } = await mockCeremony(page, flow, response);
    const path = ceremonyPath(flow) + '/complete';
    const status = flow === 'signup' ? 409 : 400;
    const id = flow === 'signup' ? 'error.passkey.user.id.is.already.registered' : 'error.passkey.security_key.assertion.invalid';
    await page.route('**' + path, (route) => route.fulfill({
      status, json: errorBody(id, 'Private credential detail', status, path),
    }), { times: 1 });
    await (await openKeyForm(page, flow)).fill(mailbox);
    const button = keyButton(page, flow);
    await button.click();
    await expect(page.getByRole('alert')).toHaveText(
      flow === 'signup' ? 'An account with this email already exists.' : message,
    );
    await expect(button).toBeEnabled();
    expect(starts).toHaveLength(1);
    await button.click();
    await expectSignedIn(page, response);
    expect(starts).toHaveLength(2);
  });
}

test('REQ-2 a security-key sign-in under a hosted parent returns once to its relying party', async ({ page }) => {
  await setupKeyApp(page, 'sign_in');
  const landings = await mockHostedParent(page);
  const redirect = callback + '?code=key-code&state=rp-state';
  await stubKeyBrowser(page, 'signin');
  const { starts } = await mockCeremony(page, 'signin', { redirect_url: redirect });
  await (await openKeyForm(page, 'signin', '?parent_challenge_id=' + parent)).fill(mailbox);
  await keyButton(page, 'signin').click();
  await expectAtRelyingParty(page, landings);
  expect(landings[0]?.url).toBe(redirect);
  expect(starts).toEqual([expect.objectContaining({ parent_challenge_id: parent })]);
});
