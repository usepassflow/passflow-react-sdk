import type { Locator, Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { jwt } from './email-verification.helpers';
import { corsHeaders } from './enrollment-contract.helpers';
import { expectSignedIn } from './hosted-page.helpers';
import {
  answerTypedCodes,
  appOrigin,
  expiresAt,
  info,
  OTP,
  setupPasswordless,
  successUrl,
  tokens,
} from './passwordless-approval.helpers';
import { enrolDeviceKey, mockRoute } from './push-runtime.helpers';
import appSettings from './responses/app-settings-default.json';
import { storybookUrl } from './second-factor-screens.helpers';
import { waitForStoryRendered } from './storybook.helpers';

// Regression: a code pasted with white space or a dash was dropped without a message.
// Every screen that takes a code in FieldOtp, pasted for real (system clipboard and the paste key), never by setting the
// value: the code fills the field and the screen takes it once, as it takes a clean paste.
test.use({
  locale: 'en-US',
  timezoneId: 'UTC',
  viewport: { width: 715, height: 900 },
  permissions: ['clipboard-read', 'clipboard-write'],
});

/** Puts the text on the system clipboard and pastes it into the field with the keyboard. */
const paste = async (page: Page, field: Locator, text: string) => {
  await expect(field).toBeEnabled();
  await field.focus();
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await field.press('ControlOrMeta+V');
};

/** Lets a late second submit land: two frames and a timer turn after the page has gone quiet. */
const settle = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 150)))),
  );

// Storybook screens: every call of a story's handlers is announced on the preview channel.
type ActionEvent = { data: { name: string; args: unknown[] } };
type StoryWindow = {
  __calls: { name: string; args: unknown[] }[];
  __STORYBOOK_ADDONS_CHANNEL__: { on: (event: string, listener: (event: ActionEvent) => void) => void };
};

/** Opens a story (in the theme it asks for) and records every call of its handlers from here on. */
const openScreen = async (page: Page, id: string) => {
  await page.goto(`${storybookUrl}/iframe.html?id=${id}&viewMode=story&globals=a11y.manual:!true`);
  await waitForStoryRendered(page);
  await page.evaluate(() => {
    const preview = window as unknown as StoryWindow;
    preview.__calls = [];
    preview.__STORYBOOK_ADDONS_CHANNEL__.on('storybook/actions/action-event', ({ data }) => {
      preview.__calls.push({ name: data.name, args: data.args });
    });
  });
};

/** The arguments of every `onSubmit` call so far. */
const submits = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as StoryWindow).__calls.filter(({ name }) => /onSubmit$/.test(name)).map(({ args }) => args),
  );

/** Expects exactly one submit, with these leading arguments, also after the page has gone quiet. */
const expectOneSubmit = async (page: Page, ...args: unknown[]) => {
  const leading = async () => (await submits(page)).map((call) => call.slice(0, args.length));
  await expect.poll(leading).toEqual([args]);
  await settle(page);
  expect(await leading()).toEqual([args]);
};

/** A clean paste of the code, and the same code split by a space (or a dash) in the middle. */
const pastes = (code: string, gap: ' ' | '-' = ' ') => {
  const half = Math.ceil(code.length / 2);
  return [
    ['the code as it is', code],
    [gap === ' ' ? 'the code with a space' : 'the code with a dash', code.slice(0, half) + gap + code.slice(half)],
  ] as const;
};

for (const [what, text] of pastes('123456')) {
  test(`email code: ${what} fills the boxes and submits once`, async ({ page }) => {
    await openScreen(page, 'components-loginscreen--email-code-dark-theme');
    const field = page.getByRole('textbox', { name: 'We sent a code to a***@example.com.' });

    await paste(page, field, text);

    await expect(field).toHaveValue('123456');
    await expectOneSubmit(page, '123456');
  });

  test(`two-factor code: ${what} fills the boxes, and Verify submits it once`, async ({ page }) => {
    await openScreen(page, 'components-loginscreen--two-factor-code-interactive');
    const field = page.getByRole('textbox', { name: 'Verification code' });

    await paste(page, field, text);

    await expect(field).toHaveValue('123456');
    await page.getByRole('button', { name: 'Verify', exact: true }).click();
    await expectOneSubmit(page);
  });

  test(`device second factor: ${what} submits the authenticator code once, with no click`, async ({ page }) => {
    await openScreen(page, 'components-loginscreen--device-second-factor');
    const field = page.locator('#second-factor-code');

    await paste(page, field, text);

    await expect(field).toHaveValue('123456');
    await expectOneSubmit(page, 'totp', '123456');
  });
}

test('device second factor: pasting the same code again over it does not submit it again', async ({ page }) => {
  await openScreen(page, 'components-loginscreen--device-second-factor');
  const field = page.locator('#second-factor-code');
  await paste(page, field, '123456');
  await expectOneSubmit(page, 'totp', '123456');

  await field.press('ControlOrMeta+A');
  await field.press('ControlOrMeta+V');

  await expect(field).toHaveValue('123456');
  await expectOneSubmit(page, 'totp', '123456');
});

for (const [what, text] of pastes('12345678')) {
  test(`authenticator setup: ${what} fills eight boxes, and Confirm submits it once`, async ({ page }) => {
    await openScreen(page, 'components-loginscreen--two-factor-setup-code-eight-digits');
    const field = page.getByRole('textbox');

    await paste(page, field, text);

    await expect(field).toHaveValue('12345678');
    await page.getByRole('button', { name: 'Confirm & Enable', exact: true }).click();
    await expectOneSubmit(page, '12345678');
  });
}

for (const [story, factor] of [
  ['challenge', 'authenticator'],
  ['challenge-code-sent', 'emailed'],
] as const) {
  for (const [what, text] of pastes('123456', '-')) {
    test(`step-up dialog, ${factor} code: ${what} submits once`, async ({ page }) => {
      await openScreen(page, `components-upgradedialog--${story}`);
      const field = page.getByRole('dialog').getByTestId('upgrade-dialog-code');

      await paste(page, field, text);

      await expect(field).toHaveValue('123456');
      await expectOneSubmit(page, '123456');
    });
  }
}

// Runtime screens in the demo app, with the API mocked.

for (const [what, text] of pastes(OTP)) {
  test(`emailed code card: ${what} signs the user in with that code, once`, async ({ page }) => {
    const completes = await answerTypedCodes(page, tokens());
    await setupPasswordless(page, { pkce: false, magic: false });
    await page.route('**/app/settings', (route) =>
      route.fulfill({
        json: {
          ...appSettings,
          active: true,
          force_passwordless_login: false,
          defaults: { redirect: successUrl },
          auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'otp', transport: 'email' } }],
        },
      }),
    );
    await page.route('**/auth/passwordless/start', (route) =>
      route.fulfill({ json: { challenge_id: 'row-1', expires_at: expiresAt } }),
    );
    await page.goto(`${appOrigin}/hosted/signin?appid=app-the-user-started-on`);
    await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
    await page.getByRole('button', { name: 'Sign In with email code', exact: true }).click();
    const field = page.getByRole('textbox', { name: 'Verification code', exact: true });

    await paste(page, field, text);

    await expectSignedIn(page);
    await settle(page);
    expect(completes).toEqual([expect.objectContaining({ challenge_id: 'row-1', otp: OTP })]);
  });
}

for (const [what, text] of pastes('004812')) {
  test(`push approval: ${what} fills the number, and Approve sends it`, async ({ page }) => {
    await enrolDeviceKey(page);
    await page.evaluate(() => {
      for (const key of ['access', 'refresh', 'id_token']) localStorage.removeItem(key);
      sessionStorage.clear();
    });
    await page.context().clearCookies();
    await mockRoute(page, '/auth/push/approval/info', 'POST', () => ({
      json: info({ state: 'pending', ip: '203.0.113.9', attempts_left: 3, location: 'Lisbon, Portugal' }),
    }));
    const writes = await mockRoute(page, '/auth/push/approval/decide', 'POST', () => ({ json: { state: 'approved' } }));
    await page.goto(`${appOrigin}/push/push-approval?challenge_id=approval-row`);
    const field = page.getByLabel('Number from the sign-in screen', { exact: true });

    await paste(page, field, text);

    await expect(field).toHaveValue('004812');
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Approved. Go back to your sign-in screen.');
    expect(writes.map((write) => write.postDataJSON().number)).toEqual(['004812']);
  });
}

for (const [what, text] of pastes('123456')) {
  test(`two-factor challenge form: ${what} signs the user in with that code, once`, async ({ page }) => {
    const verified: string[] = [];
    await page.route('**/v2/auth/2fa/**', async (route: Route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({
          status: 204,
          headers: {
            ...corsHeaders,
            'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
          },
        });
        return;
      }
      const path = new URL(request.url()).pathname;
      if (path === '/v2/auth/2fa/challenge') {
        await route.fulfill({
          headers: corsHeaders,
          json: { challenge_id: 'totp-challenge', method: 'totp', alternative_methods: [] },
        });
        return;
      }
      if (path === '/v2/auth/2fa/verify') {
        verified.push(String((request.postDataJSON() as { response?: unknown }).response));
        await route.fulfill({
          headers: corsHeaders,
          json: {
            access_token: jwt({ type: 'access', aud: ['test_app_id'] }),
            refresh_token: jwt({ type: 'refresh', aud: ['test_app_id'] }),
          },
        });
        return;
      }
      await route.fulfill({ status: 501, headers: corsHeaders, json: { error: 'Not mocked' } });
    });
    await page.goto(`${appOrigin}/two-factor-challenge`);
    const field = page.getByRole('textbox', { name: 'Enter the verification code' });

    await paste(page, field, text);

    await expect(field).toHaveValue('123456');
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await settle(page);
    expect(verified).toEqual(['123456']);
  });
}
