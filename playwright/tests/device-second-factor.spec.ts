import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { openStoryIn, type Theme } from './second-factor-screens.helpers';

// The second step of the device approval page: the authenticator code goes into the shared code boxes and submits on
// its last digit; a recovery code and a code of unknown length go into a text field and wait for Verify.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const story = (name: string) => `components-loginscreen--device-second-factor${name}`;
const field = (page: Page) => page.locator('#second-factor-code');
const boxes = (page: Page) => page.locator('.passflow-field-otp');
const verify = (page: Page) => page.getByRole('button', { name: 'Verify', exact: true });

type Submit = { name: string; args: unknown[] };
type ActionEvent = { data: { name: string; args: unknown[] } };
type StoryWindow = {
  __submits: Submit[];
  __STORYBOOK_ADDONS_CHANNEL__: { on: (event: string, listener: (event: ActionEvent) => void) => void };
};

/**
 * Opens a device second-factor story and records every call of the story's handlers: Storybook announces each one on
 * its preview channel. The list is read back with `submits`.
 */
const open = async (page: Page, name: string, theme: Theme = 'light') => {
  await openStoryIn(page, story(name), theme, theme);
  await page.evaluate(() => {
    const preview = window as unknown as StoryWindow;
    preview.__submits = [];
    preview.__STORYBOOK_ADDONS_CHANNEL__.on('storybook/actions/action-event', ({ data }) => {
      preview.__submits.push({ name: data.name, args: data.args });
    });
  });
};

/** The codes submitted so far, as `[factor, code]` pairs. */
const submits = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as StoryWindow).__submits.filter(({ name }) => /onSubmit$/.test(name)).map(({ args }) => args),
  );

/** Every handler call so far, by handler name. */
const calls = (page: Page) => page.evaluate(() => (window as unknown as StoryWindow).__submits.map(({ name }) => name));

/** Lets a late second submit land: two frames and a timer turn after the page has gone quiet. */
const settle = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 150)))),
  );

const shot = async (page: Page, name: string) => {
  const dir = process.env.ONE_COMPONENT_SHOTS_DIR;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `device-second-factor-${name}.png`), fullPage: true });
};

for (const [name, digits, code] of [
  ['', 6, '123456'],
  ['-eight-digits', 8, '12345678'],
] as const) {
  test(`the last of ${digits} digits submits the authenticator code once, with no click`, async ({ page }) => {
    await open(page, name);
    await expect(boxes(page)).toHaveCount(digits);

    await field(page).pressSequentially(code);

    await expect.poll(() => submits(page)).toEqual([['totp', code]]);
    await settle(page);
    expect(await submits(page)).toEqual([['totp', code]]);
    await shot(page, `${digits}-digits-light`);
  });

  test(`${digits - 1} of ${digits} digits do not submit, and Verify stays disabled`, async ({ page }) => {
    await open(page, name);

    await field(page).pressSequentially(code.slice(0, -1));

    await expect(field(page)).toHaveValue(code.slice(0, -1));
    await expect(verify(page)).toBeVisible();
    await expect(verify(page)).toBeDisabled();
    await settle(page);
    expect(await submits(page)).toEqual([]);
  });
}

test('a pasted whole code submits once', async ({ page }) => {
  await open(page, '');

  await field(page).fill('654321');

  await expect.poll(() => submits(page)).toEqual([['totp', '654321']]);
  await settle(page);
  expect(await submits(page)).toEqual([['totp', '654321']]);
});

test('a code of unknown length never submits by itself: eight digits wait for Verify', async ({ page }) => {
  await open(page, '-length-unknown');
  await expect(boxes(page)).toHaveCount(0);

  await field(page).pressSequentially('12345678');
  await expect(field(page)).toHaveValue('12345678');
  await settle(page);
  expect(await submits(page)).toEqual([]);

  await verify(page).click();
  await expect.poll(() => submits(page)).toEqual([['totp', '12345678']]);
  await settle(page);
  expect(await submits(page)).toEqual([['totp', '12345678']]);
});

test('a code of unknown length submits six digits on Verify, and takes no ninth digit', async ({ page }) => {
  await open(page, '-length-unknown');

  await field(page).pressSequentially('123456');
  await settle(page);
  expect(await submits(page)).toEqual([]);
  await verify(page).click();
  await expect.poll(() => submits(page)).toEqual([['totp', '123456']]);

  await field(page).fill('');
  await field(page).pressSequentially('123456789');
  await expect(field(page)).toHaveValue('12345678');
});

test('a code of unknown length pasted with spaces keeps every digit, and Verify submits the digits', async ({ page }) => {
  await open(page, '-length-unknown');

  await field(page).fill('1234 5678');
  await expect(field(page)).toHaveValue('12345678');
  await field(page).fill(' 123 456 ');
  await expect(field(page)).toHaveValue('123456');
  await verify(page).click();
  await expect.poll(() => submits(page)).toEqual([['totp', '123456']]);
});

test('a recovery code is typed into a text field and only Verify submits it', async ({ page }) => {
  await open(page, '');
  await page.getByRole('button', { name: 'Use recovery code', exact: true }).click();
  const recovery = page.getByRole('textbox', { name: 'Recovery code' });
  await expect(recovery).toHaveAttribute('id', 'second-factor-code');
  await expect(boxes(page)).toHaveCount(0);

  await recovery.pressSequentially('K7QM-2XRD-9WTB');
  await settle(page);
  expect(await submits(page)).toEqual([]);

  await verify(page).click();
  await expect.poll(async () => (await submits(page)).length).toBe(1);
  const [method, sent] = (await submits(page)).flat();
  expect(method).toBe('recovery_codes');
  expect(String(sent).toUpperCase()).toBe('K7QM-2XRD-9WTB');
  await shot(page, 'recovery-light');
});

test('switching factor submits nothing and a code typed after switching back submits once', async ({ page }) => {
  await open(page, '');
  await field(page).pressSequentially('123');
  await page.getByRole('button', { name: 'Use recovery code', exact: true }).click();
  await page.getByRole('button', { name: 'Use authenticator app', exact: true }).click();
  await expect(boxes(page)).toHaveCount(6);
  await expect(field(page)).toHaveValue('');
  expect(await submits(page)).toEqual([]);

  await field(page).pressSequentially('246810');

  await expect.poll(() => submits(page)).toEqual([['totp', '246810']]);
  await settle(page);
  expect(await submits(page)).toEqual([['totp', '246810']]);
});

test('with a recovery code alone only Verify submits', async ({ page }) => {
  await open(page, '-recovery-only');
  await expect(boxes(page)).toHaveCount(0);
  await expect(verify(page)).toBeDisabled();

  await field(page).pressSequentially('K7QM-2XRD-9WTB');
  await settle(page);
  expect(await submits(page)).toEqual([]);
  await verify(page).click();

  await expect.poll(async () => (await submits(page)).map(([method]) => method)).toEqual(['recovery_codes']);
});

test('a code being checked takes no typing and submits nothing', async ({ page }) => {
  await open(page, '-checking');
  await expect(boxes(page)).toHaveCount(6);
  await expect(field(page)).toBeDisabled();

  await page.keyboard.type('123456');
  await settle(page);

  expect(await calls(page)).toEqual([]);
});

test('a wrong code keeps the boxes, and the next whole code submits once', async ({ page }) => {
  await open(page, '-invalid');
  await expect(page.getByRole('alert')).toHaveText('Wrong code. Try again.');
  await expect(boxes(page)).toHaveCount(6);
  await expect(verify(page)).toBeDisabled();

  await field(page).pressSequentially('135790');

  await expect.poll(() => submits(page)).toEqual([['totp', '135790']]);
  await settle(page);
  expect(await submits(page)).toEqual([['totp', '135790']]);
});

test('the code boxes are drawn in the dark theme too', async ({ page }) => {
  await open(page, '', 'dark');

  await expect(boxes(page)).toHaveCount(6);
  await expect(field(page)).toHaveAttribute('id', 'second-factor-code');
  await shot(page, '6-digits-dark');
});
