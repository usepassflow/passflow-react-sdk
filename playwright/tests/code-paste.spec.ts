import type { Locator, Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { jwt } from './email-verification.helpers';
import { corsHeaders } from './enrollment-contract.helpers';
import { endpoint, failure, land, ok, paths, runtime } from './enrollment-runtime.helpers';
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

/** The emailed code card of a started sign-in, and the bodies it sends. Only `OTP` signs the user in. */
const openEmailedCode = async (page: Page) => {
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
  return completes;
};

for (const [what, text] of pastes(OTP)) {
  test(`emailed code card: ${what} signs the user in with that code, once`, async ({ page }) => {
    const completes = await openEmailedCode(page);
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

// Regression: after a refused code the last box stays selected, and a new code pasted there replaced only that digit.
const wrongCode = '123450';

/** Each screen with a wrong code in its boxes and the refusal shown. */
const refusedCodes = {
  'two-factor code': async (page: Page) => {
    const flow = await runtime(page, 'verify');
    await endpoint(page, paths.verify, () =>
      sent().at(-1) === OTP ? ok(tokens()) : failure('error.api.request.2fa_code.invalid', 401),
    );
    const sent = () => flow.posts.filter((post) => post.path === paths.verify).map((post) => post.body.code);
    await land(page, 'verify');
    return { field: page.getByRole('textbox', { name: 'Verification code' }), sent };
  },
  'emailed code': async (page: Page) => {
    const completes = await openEmailedCode(page);
    return {
      field: page.getByRole('textbox', { name: 'Verification code', exact: true }),
      sent: () => completes.map((body) => body.otp),
    };
  },
};

for (const [name, open] of Object.entries(refusedCodes)) {
  const refused = async (page: Page) => {
    const screen = await open(page);
    await paste(page, screen.field, wrongCode);
    await expect(page.getByRole('alert')).toContainText('Wrong code.');
    await expect(screen.field).toBeFocused();
    await expect(screen.field).toHaveValue(wrongCode);
    return screen;
  };

  for (const selectsAll of [false, true]) {
    test(`${name}: a new code pasted after a refused one${selectsAll ? ', with all selected,' : ''} replaces it whole`, async ({
      page,
    }) => {
      const { field, sent } = await refused(page);

      if (selectsAll) await field.press('ControlOrMeta+A');
      await paste(page, field, OTP);

      await expect.poll(sent).toEqual([wrongCode, OTP]);
      await expect(field).toHaveCount(0);
      expect(sent()).toEqual([wrongCode, OTP]);
    });
  }

  for (const [box, position] of [
    ['first', 0],
    ['last', 5],
  ] as const) {
    test(`${name}: a new code pasted after a click on the ${box} box replaces the refused one whole`, async ({ page }) => {
      const { field, sent } = await refused(page);
      const target = await page.locator('.passflow-field-otp').nth(position).boundingBox();
      if (!target) throw new Error('expected the boxes to be drawn');

      // A real click: the field lies over the drawn boxes.
      await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
      await paste(page, field, OTP);

      await expect.poll(sent).toEqual([wrongCode, OTP]);
      await expect(field).toHaveCount(0);
      expect(sent()).toEqual([wrongCode, OTP]);
    });
  }

  test(`${name}: the refused code pasted again stays as it is and is not sent again`, async ({ page }) => {
    const { field, sent } = await refused(page);

    await paste(page, field, wrongCode);
    await settle(page);

    await expect(field).toHaveValue(wrongCode);
    expect(sent()).toEqual([wrongCode]);
  });
}

/** The code boxes alone, with the text between `start` and `end` selected. */
const openBoxes = async (page: Page, story: 'filled' | 'alphanumeric', start: number, end = start) => {
  await openScreen(page, `components-fieldotp--${story}`);
  const field = page.getByRole('textbox', { name: 'Verification code' });
  await field.focus();
  await field.evaluate((input: HTMLInputElement, range) => input.setSelectionRange(range[0], range[1]), [start, end] as const);
  await settle(page);
  return field;
};

for (const [where, start, end] of [
  ['the cursor at the start', 0, 0],
  ['the cursor in the middle', 3, 3],
  ['two digits selected', 1, 3],
  ['the last digit selected', 5, 6],
] as const) {
  for (const [what, text] of pastes(OTP)) {
    test(`code boxes with ${where}: ${what} replaces the whole field`, async ({ page }) => {
      const field = await openBoxes(page, 'filled', start, end);

      await paste(page, field, text);

      await expect(field).toHaveValue(OTP);
    });
  }
}

test('code boxes for letters and digits: a pasted full code replaces a part already typed', async ({ page }) => {
  const field = await openBoxes(page, 'alphanumeric', 1);

  await paste(page, field, 'WDJ-9HT');

  await expect(field).toHaveValue('WDJ9HT');
});

test('code boxes: a shorter paste changes only what is selected', async ({ page }) => {
  const field = await openBoxes(page, 'filled', 1, 3);

  await paste(page, field, '99');

  await expect(field).toHaveValue('199456');
});

test('code boxes: a pasted word as long as the code leaves the digits and the selection', async ({ page }) => {
  const field = await openBoxes(page, 'filled', 1, 3);

  await paste(page, field, 'abcdef');
  await settle(page);

  await expect(field).toHaveValue('123456');
  expect(await field.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([1, 3]);
});

test('code boxes: typing and autofill work as before in a full field', async ({ page }) => {
  const field = await openBoxes(page, 'filled', 5, 6);

  await field.press('9');
  await expect(field).toHaveValue('123459');
  // Autofill sets the value and sends an input event, with no paste.
  await field.fill(OTP);
  await expect(field).toHaveValue(OTP);
});
