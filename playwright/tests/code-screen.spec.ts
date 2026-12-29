import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { drawnLeft } from './edges.helpers';
import { expectSignedIn } from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import {
  answerTypedCodes,
  appOrigin,
  errorBody,
  expiresAt,
  OTP,
  setupPasswordless,
  successUrl,
  tokens,
  WRONG_CODE_COPY,
  WRONG_OTP,
} from './passwordless-approval.helpers';
import appSettings from './responses/app-settings-default.json';

const ENDED_COPY = 'This verification request is no longer available. Start again to request a new link or code.';

const identities = {
  email: {
    label: 'Email',
    address: 'mailbox@example.com',
    button: 'Sign In with email code',
    title: 'Verify your email',
    transport: 'email',
  },
  phone: {
    label: 'Phone number',
    address: '+14155552671',
    button: 'Sign In with SMS code',
    title: 'Verify your phone',
    transport: 'sms',
  },
} as const;

const themes = {
  light: {
    card: 'rgb(255, 255, 255)',
    style: { primary_color: '#0c59dd', text_color: '#1e1e1e', background_color: '#ffffff', card_color: '#ffffff' },
  },
  dark: {
    card: 'rgb(27, 39, 51)',
    style: { primary_color: '#7fd1ff', text_color: '#f2f5f7', background_color: '#101820', card_color: '#1b2733' },
  },
} as const;

type Theme = keyof typeof themes;

/** Asks the hosted sign-in form for a code, and stops on the code screen. Each start gives a new challenge: row-1, row-2. */
const askForCode = async (page: Page, identity: keyof typeof identities = 'email', theme: Theme = 'light') => {
  const { label, address, button, title, transport } = identities[identity];
  let starts = 0;
  await setupPasswordless(page, { pkce: false, magic: false });
  await page.emulateMedia({ colorScheme: theme });
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: {
        ...appSettings,
        active: true,
        force_passwordless_login: false,
        defaults: { redirect: successUrl },
        auth_strategies: [{ type: 'internal', strategy: { identity, challenge: 'otp', transport } }],
        login_app_theme: {
          application_name: 'Acme Portal',
          color_scheme: theme,
          light_style: themes.light.style,
          dark_style: themes.dark.style,
        },
      },
    }),
  );
  await page.route('**/auth/passwordless/start', (route) => {
    starts += 1;
    return route.fulfill({ json: { challenge_id: `row-${starts}`, expires_at: expiresAt } });
  });
  await page.goto(`${appOrigin}/hosted/signin?appid=app-the-user-started-on`);
  await page.getByLabel(label, { exact: true }).fill(address);
  await page.getByRole('button', { name: button, exact: true }).click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await expect(codeField(page)).toBeVisible();
};

const codeField = (page: Page) => page.getByRole('textbox', { name: 'Verification code', exact: true });
const boxes = (page: Page) => page.locator('.passflow-field-otp');

/** The element the code field names as its description: the error. */
const errorBox = async (page: Page) => {
  await expect(codeField(page)).toHaveAttribute('aria-describedby', /./);
  return page.locator(`[id="${await codeField(page).getAttribute('aria-describedby')}"]`);
};

const typeWrongCode = async (page: Page) => {
  await codeField(page).pressSequentially(WRONG_OTP);
  await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');
};

for (const identity of ['email', 'phone'] as const) {
  test(`a wrong ${identity} code says so, and the corrected code signs the user in`, async ({ page }) => {
    const completes = await answerTypedCodes(page, tokens());
    await askForCode(page, identity);

    await typeWrongCode(page);
    await expect(page.getByText(WRONG_CODE_COPY, { exact: true })).toBeVisible();
    await expect(page.getByText(ENDED_COPY, { exact: true })).toHaveCount(0);

    await expect(codeField(page)).toHaveValue('');
    await codeField(page).pressSequentially(OTP);

    await expectSignedIn(page);
    expect(completes).toEqual([
      expect.objectContaining({ challenge_id: 'row-1', otp: WRONG_OTP }),
      expect.objectContaining({ challenge_id: 'row-1', otp: OTP }),
    ]);
  });
}

test('the first digit typed after a wrong code clears the error', async ({ page }) => {
  await answerTypedCodes(page, tokens());
  await askForCode(page);
  await typeWrongCode(page);
  const error = await errorBox(page);
  await expect(error).toBeVisible();
  await expect(codeField(page)).toHaveValue('');

  await codeField(page).press('6');

  await expect(codeField(page)).toHaveValue('6');
  await expect(codeField(page)).not.toHaveAttribute('aria-invalid');
  await expect(error).toHaveCount(0);
});

test('Resend after a wrong code empties the field, sends no code by itself and uses the new challenge', async ({ page }) => {
  await page.clock.install();
  const completes = await answerTypedCodes(page, tokens());
  await askForCode(page);
  const api = page.waitForRequest('**/auth/passwordless/complete');
  await typeWrongCode(page);

  await page.clock.runFor(31_000);
  await page.getByRole('button', { name: 'Resend' }).click();
  await expect(page).toHaveURL(/challenge_id=row-2/);

  await expect(codeField(page)).toHaveValue('');
  await expect(codeField(page)).not.toHaveAttribute('aria-invalid');
  await expect(codeField(page)).toHaveAccessibleDescription('');
  await waitForRequestsSoFar(page, (await api).url());
  expect(completes).toHaveLength(1);

  await codeField(page).pressSequentially(OTP);
  await expectSignedIn(page);
  expect(completes.slice(1)).toEqual([expect.objectContaining({ challenge_id: 'row-2', otp: OTP })]);
});

test('Resend puts the focus back in the empty code field', async ({ page }) => {
  await page.clock.install();
  await answerTypedCodes(page, tokens());
  await askForCode(page);
  await typeWrongCode(page);

  await page.clock.runFor(31_000);
  await page.getByRole('button', { name: 'Resend' }).click();

  await expect(page).toHaveURL(/challenge_id=row-2/);
  await expect(codeField(page)).toBeFocused();
});

test('a wrong-code answer that comes after Resend does not mark the empty field', async ({ page }) => {
  await page.clock.install();
  await askForCode(page);
  let answerCheck = () => {};
  const held = new Promise<void>((resolve) => {
    answerCheck = resolve;
  });
  await page.route('**/auth/passwordless/complete', async (route) => {
    await held;
    await route.fulfill({
      status: 400,
      json: errorBody('error.otp.incorrect', WRONG_CODE_COPY, 400, '/auth/passwordless/complete'),
    });
  });
  await codeField(page).pressSequentially(WRONG_OTP);
  await page.clock.runFor(31_000);
  await page.getByRole('button', { name: 'Resend' }).click();
  await expect(page).toHaveURL(/challenge_id=row-2/);

  // The hook logs each refused check right before it would show it.
  const refused = page.waitForEvent('console', (message) => message.text().includes('passwordless verification failed'));
  answerCheck();
  await refused;
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

  await expect(codeField(page)).not.toHaveAttribute('aria-invalid');
  await expect(page.getByText(WRONG_CODE_COPY, { exact: true })).toHaveCount(0);
});

test('after a wrong code the focused box is drawn with a thicker outline', async ({ page }) => {
  await answerTypedCodes(page, tokens());
  await askForCode(page);
  await typeWrongCode(page);
  const outlines = () =>
    boxes(page).evaluateAll((all) => all.map((box) => Number.parseFloat(getComputedStyle(box).outlineWidth)));

  await expect(codeField(page)).toHaveValue('');
  await expect(codeField(page)).toBeFocused();
  const plain = (await outlines())[1] ?? Number.NaN;
  await expect
    .poll(async () => (await outlines()).map((width) => width > plain))
    .toEqual([true, false, false, false, false, false]);
  await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');
});

for (const width of [1280, 360]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`the code screen keeps one left edge and its card width through an error at ${width}px in ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      // Long enough to need more than one line, as a translated message can be.
      await answerTypedCodes(page, tokens(), `${WRONG_CODE_COPY} ${WRONG_CODE_COPY} ${WRONG_CODE_COPY}`);
      await askForCode(page, 'email', theme);
      await page.evaluate(() => document.fonts.ready);

      const card = page.locator('.passflow-verify-otp-container');
      await expect(card).toHaveCSS('background-color', themes[theme].card);
      const parts = {
        address: page.getByRole('button', { name: identities.email.address }),
        label: page.getByText('Verification code', { exact: true }),
      };
      // A box has a 1px outline outside its own edge.
      const expectOneLeftEdge = async (shown: Record<string, ReturnType<Page['locator']>>) => {
        const firstBox = await drawnLeft(boxes(page).first());
        for (const [name, part] of Object.entries(shown)) {
          expect.soft(Math.abs((await drawnLeft(part)) - firstBox), `${name} to the first code box`).toBeLessThanOrEqual(1);
        }
      };
      const cardWidth = () => card.evaluate((element) => element.getBoundingClientRect().width);

      await expectOneLeftEdge(parts);
      const before = await cardWidth();
      await typeWrongCode(page);
      await expectOneLeftEdge({ ...parts, error: await errorBox(page) });
      expect(await cardWidth()).toBeCloseTo(before, 1);
    });
  }
}

test('the code is one input that a phone can fill, and pasting the whole code signs the user in', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: appOrigin });
  const completes = await answerTypedCodes(page, tokens());
  await askForCode(page);

  await expect(page.getByRole('textbox')).toHaveCount(1);
  await expect(codeField(page)).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(codeField(page)).toHaveAttribute('inputmode', 'numeric');

  await page.evaluate((code) => navigator.clipboard.writeText(code), OTP);
  await codeField(page).press('ControlOrMeta+v');

  await expectSignedIn(page);
  expect(completes).toEqual([expect.objectContaining({ challenge_id: 'row-1', otp: OTP })]);
});

test('pasting the same code again on iOS while it is checked sends nothing', async ({ page }) => {
  // The code field takes its iOS path, where a paste reports the value even when it did not change.
  await page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (...args: [string, string?]) =>
      args[0] === '-webkit-touch-callout' || supports(...(args as [string, string]));
  });
  await answerTypedCodes(page, tokens());
  let attempts = 0;
  let answerCheck = () => {};
  const held = new Promise<void>((resolve) => {
    answerCheck = resolve;
  });
  await page.route('**/auth/passwordless/complete', async (route) => {
    attempts += 1;
    await held;
    await route.fallback();
  });
  await askForCode(page);
  const api = page.waitForRequest('**/auth/passwordless/complete');
  await codeField(page).pressSequentially(WRONG_OTP);
  const apiUrl = (await api).url();
  await expect(codeField(page)).toHaveValue(WRONG_OTP);

  const isHandled = await codeField(page).evaluate((input: HTMLInputElement, code) => {
    input.setSelectionRange(0, code.length);
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', code);
    return !input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, WRONG_OTP);

  expect(isHandled).toBe(true);
  await waitForRequestsSoFar(page, apiUrl);
  expect(attempts).toBe(1);

  answerCheck();
  await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');
  expect(attempts).toBe(1);
});

for (const id of ['error.not.found', 'error.otp.expired']) {
  test(`a request that ended with ${id} says to start again`, async ({ page }) => {
    await askForCode(page);
    await page.route('**/auth/passwordless/complete', (route) =>
      route.fulfill({ status: 400, json: errorBody(id, 'Server text', 400, '/auth/passwordless/complete') }),
    );

    await codeField(page).pressSequentially(OTP);

    await expect(page.getByText(ENDED_COPY, { exact: true })).toBeVisible();
  });
}
