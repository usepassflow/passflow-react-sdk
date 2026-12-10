import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { jwt } from './email-verification.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { appOrigin, setupPasswordless } from './passwordless-approval.helpers';
import { type Answer, err } from './push-runtime.helpers';
import { waitForStoryRendered } from './storybook.helpers';
import {
  heldTotp,
  methodsPath,
  registeredMethod,
  registeredMethods,
  stubRegisteredMethods,
} from './upgrade-held-factors.helpers';

// The in-app step-up dialog on an app page (/step-up, see src/dev-step-up.tsx) whose own API answers 403 with a
// challenge that names no factors. The dialog then offers only the factors the Passflow server lists for the user
// (`GET /v2/user/2fa/methods?purpose=upgrade`) that reach the challenge's level.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const appId = 'step-up-app';
const noFactorCopy = 'To continue, set up a second factor for your account first.';

type Challenge = { acr_values?: string; max_age?: number; available_factors?: string[]; totp_digits?: number };
const challenge = (body: Challenge) => ({ status: 403, json: { error: 'upgrade_required', ...body } });
/** A level-2 challenge with no factor list, as an app API's RFC 9470 answer is. */
const listless = challenge({ acr_values: '2' });

const protectedSettled = (page: Page) => page.evaluate(() => document.documentElement.dataset.protectedResult ?? '');
const dialog = (page: Page) => page.getByTestId('upgrade-dialog');
const factorButtons = (page: Page) => dialog(page).locator('[data-testid^="upgrade-dialog-factor-"]');

const signedInOnStepUp = async (page: Page, protectedReplies: Array<{ status: number; json: unknown }>) => {
  await setupPasswordless(page, { pkce: false });
  await page.addInitScript(
    ({ access, refresh }) => {
      localStorage.setItem('access', access);
      localStorage.setItem('refresh', refresh);
    },
    {
      access: jwt({ type: 'access', aud: [appId], scopes: ['openid'], acr: '1' }),
      refresh: jwt({ type: 'refresh', aud: [appId] }),
    },
  );
  let calls = 0;
  await page.route('**/api/protected', async (route) => {
    const reply = protectedReplies[Math.min(calls++, protectedReplies.length - 1)];
    await route.fulfill(reply as { status: number; json: unknown });
  });
  const upgradeStarts: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/auth/upgrade')) upgradeStarts.push(request.url());
  });
  await page.goto(`${appOrigin}/step-up`);
  await expect(page.getByRole('button', { name: 'Load protected' })).toBeVisible();
  return { calls: () => calls, upgradeStarts };
};

const loadProtected = (page: Page) => page.getByRole('button', { name: 'Load protected' }).click();

/** Opens "use another way" when the dialog offers it, so every offered factor is listed. */
const showEveryFactor = async (page: Page) => {
  const alternatives = dialog(page).getByTestId('upgrade-dialog-alternatives');
  if (await alternatives.isVisible()) await alternatives.click();
};

/** The text of a catalogued dialog state, as the component library renders it. */
const storyDialogText = async (page: Page, id: string) => {
  await page.goto(`${storybookUrl}/iframe.html?id=components-upgradedialog--${id}&viewMode=story`);
  await waitForStoryRendered(page);
  const text = await page.getByRole('dialog').innerText();
  return text.replace(/\s+/g, ' ').trim();
};

test('REQ-3 a list-less challenge offers only the factors the server lists for the user', async ({ page }) => {
  const methods = await stubRegisteredMethods(page, heldTotp);
  const app = await signedInOnStepUp(page, [listless]);
  await loadProtected(page);

  await expect(dialog(page)).toBeVisible();
  await showEveryFactor(page);
  await expect(factorButtons(page)).toHaveCount(2);
  await expect(dialog(page).getByTestId('upgrade-dialog-factor-totp')).toBeVisible();
  await expect(dialog(page).getByTestId('upgrade-dialog-factor-recovery_codes')).toBeVisible();
  for (const absent of ['passkey', 'email_otp', 'sms_otp']) {
    await expect(dialog(page).getByTestId(`upgrade-dialog-factor-${absent}`)).toHaveCount(0);
  }
  // The authenticator app is suggested, so its code field is the one shown.
  await expect(factorButtons(page).nth(0)).toHaveAttribute('data-testid', 'upgrade-dialog-factor-totp');
  await expect(factorButtons(page).nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toBeVisible();

  expect(methods).toHaveLength(1);
  const asked = new URL(methods[0]?.url() ?? '');
  expect(asked.pathname).toBe(methodsPath);
  expect(asked.searchParams.get('purpose')).toBe('upgrade');
  expect(app.upgradeStarts).toEqual([]);
});

test('REQ-3 a user with only an authenticator app is offered only the authenticator app', async ({ page }) => {
  await stubRegisteredMethods(page, registeredMethods(registeredMethod('totp')));
  await signedInOnStepUp(page, [listless]);
  await loadProtected(page);

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toBeVisible();
  await expect(dialog(page).getByTestId('upgrade-dialog-alternatives')).toHaveCount(0);
  await showEveryFactor(page);
  for (const absent of ['passkey', 'email_otp', 'sms_otp', 'recovery_codes']) {
    await expect(dialog(page).getByTestId(`upgrade-dialog-factor-${absent}`)).toHaveCount(0);
  }
});

test('REQ-3 REQ-4 a held method that does not reach the level is not offered', async ({ page }) => {
  await stubRegisteredMethods(
    page,
    registeredMethods(registeredMethod('email_otp', '1'), registeredMethod('totp', '2'), registeredMethod('sms_otp', '')),
  );
  const app = await signedInOnStepUp(page, [listless]);
  await loadProtected(page);

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toBeVisible();
  await expect(dialog(page).getByTestId('upgrade-dialog-alternatives')).toHaveCount(0);
  await showEveryFactor(page);
  await expect(dialog(page).getByTestId('upgrade-dialog-factor-email_otp')).toHaveCount(0);
  await expect(dialog(page).getByTestId('upgrade-dialog-factor-sms_otp')).toHaveCount(0);
  // Nothing was prepared for a factor the user cannot use here.
  expect(app.upgradeStarts).toEqual([]);
});

test("REQ-3 a challenge that carries the server's factor list does not read the user's methods", async ({ page }) => {
  const methods = await stubRegisteredMethods(page, registeredMethods());
  await signedInOnStepUp(page, [challenge({ acr_values: '2', available_factors: ['totp'], totp_digits: 6 })]);
  await loadProtected(page);

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toBeVisible();
  await expect(dialog(page).locator('.passflow-field-otp')).toHaveCount(6);
  await waitForRequestsSoFar(page);
  expect(methods).toEqual([]);
});

for (const [name, answer] of [
  ['holds no factor', registeredMethods()],
  ['holds only a factor below the level', registeredMethods(registeredMethod('email_otp', '1'))],
] as const) {
  test(`REQ-4 a user who ${name} sees the no-factor message, and Close cancels`, async ({ page }) => {
    await stubRegisteredMethods(page, answer);
    const app = await signedInOnStepUp(page, [listless]);
    await loadProtected(page);

    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByText(noFactorCopy, { exact: true })).toBeVisible();
    await expect(factorButtons(page)).toHaveCount(0);
    await expect(dialog(page).getByTestId('upgrade-dialog-code')).toHaveCount(0);
    await expect(dialog(page).getByTestId('upgrade-dialog-alternatives')).toHaveCount(0);
    await expect(dialog(page).getByTestId('upgrade-dialog-submit')).toHaveCount(0);
    const close = dialog(page).getByRole('button', { name: 'Close', exact: true });
    await expect(close).toHaveCount(1);
    await expect(dialog(page).getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);

    await close.click();

    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => protectedSettled(page)).toBe('403');
    await expect(page).toHaveURL((url) => url.pathname === '/step-up');
    expect(app.calls()).toBe(1);
    expect(app.upgradeStarts).toEqual([]);
  });
}

test('REQ-5 a failed read of the methods shows the factors-unavailable message', async ({ page }) => {
  const expected = await storyDialogText(page, 'factors-unavailable');
  await stubRegisteredMethods(page, err(500, 'error.internal'));
  const app = await signedInOnStepUp(page, [listless]);
  await loadProtected(page);

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByText('Verification could not be completed', { exact: true })).toBeVisible();
  await expect(factorButtons(page)).toHaveCount(0);
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toHaveCount(0);
  // The same panel the catalog shows for this state, sentence for sentence.
  expect((await dialog(page).innerText()).replace(/\s+/g, ' ').trim()).toBe(expected);

  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => protectedSettled(page)).toBe('403');
  expect(app.calls()).toBe(1);
  expect(app.upgradeStarts).toEqual([]);
});

const olderServers: [string, Answer][] = [
  [
    'answers the methods without levels',
    {
      json: {
        registered_methods: [{ method: 'totp', requires_prepare: false, code_sent_to_hint: '', recommended: true }],
        total_count: 1,
      },
    },
  ],
  ['has no methods route (404)', err(404, 'error.api.not_found')],
];

for (const [name, answer] of olderServers) {
  test(`a Passflow server that ${name} keeps the factors offered as before`, async ({ page }) => {
    const methods = await stubRegisteredMethods(page, answer);
    const app = await signedInOnStepUp(page, [listless]);
    await loadProtected(page);

    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByTestId('upgrade-dialog-code')).toBeVisible();
    await expect(dialog(page).getByText(noFactorCopy, { exact: true })).toHaveCount(0);
    await showEveryFactor(page);
    await expect(dialog(page).getByTestId('upgrade-dialog-factor-totp')).toBeVisible();
    await expect(dialog(page).getByTestId('upgrade-dialog-factor-passkey')).toBeVisible();
    expect(methods).toHaveLength(1);
    expect(app.upgradeStarts).toEqual([]);
  });
}
