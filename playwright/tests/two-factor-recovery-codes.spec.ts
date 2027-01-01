import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybook = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const codes = ['A1B2-C3D4', 'E5F6-G7H8', 'I9J0-K1L2', 'M3N4-O5P6', 'Q7R8-S9T0', 'U1V2-W3X4', 'Y5Z6-A7B8', 'C9D0-E1F2'];
const notice = "Save these codes. Each works once, and you won't see them again.";

type Theme = 'Light' | 'Dark';

/** Opens the story in the theme. The bare iframe ignores URL globals, so the theme is set through the preview channel. */
const openStory = async (page: Page, name: string, theme: Theme = 'Light') => {
  const id = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  await page.goto(`${storybook}/iframe.html?id=components-loginscreen--${id}&viewMode=story`);
  await waitForStoryRendered(page);
  const themeClass = `storybook-passflow-${theme.toLowerCase()}`;
  const current = await page.evaluate(() => document.documentElement.className);
  if (!current.includes(themeClass)) {
    await page.evaluate(
      (value) =>
        (
          window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (event: string, payload: unknown) => void } }
        ).__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { theme: value } }),
      theme,
    );
  }
  await expect(page.locator('html')).toHaveClass(new RegExp(themeClass));
  await expect(page.getByRole('heading', { name: 'Save Your Recovery Codes' })).toBeVisible();
};

/** The element's text colour and the colour a token resolves to at the same place, read together. */
const colors = (page: Page, selector: string, token: string) =>
  page.locator(selector).evaluate((element, variable) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${variable})`;
    element.appendChild(probe);
    const token = getComputedStyle(probe).color;
    probe.remove();
    return { text: getComputedStyle(element).color, token };
  }, token);

const matches = async (page: Page, selector: string, token: string) => {
  const { text, token: value } = await colors(page, selector, token);
  return text === value;
};

test('Recovery codes · Download saves the codes as a text file', async ({ page }) => {
  await openStory(page, 'TwoFactorRecoveryCodes');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download', exact: true }).click(),
  ]);

  expect(download.suggestedFilename()).toBe('passflow-recovery-codes.txt');
  const text = await readFile(await download.path(), 'utf8');
  const [header, blank, ...rest] = text.split('\n');
  expect(header).toBe('Passflow recovery codes. Each code can be used once to sign in.');
  expect(blank).toBe('');
  expect(rest.filter(Boolean)).toEqual(codes);
});

for (const width of [320, 390, 1280]) {
  test(`Recovery codes · the longest code stays on one line at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openStory(page, 'TwoFactorLongRecoveryCodes');
    await expect(page.getByRole('listitem').first()).toHaveText('ABCD-EFGH-JKMN-PQRS');
    const shown = await page.locator('.passflow-2fa-recovery-code').evaluateAll((codes) =>
      codes.map((code) => {
        const text = document.createRange();
        text.selectNodeContents(code);
        return { lines: text.getClientRects().length, overflows: code.scrollWidth > code.clientWidth };
      }),
    );
    expect(shown).toEqual(Array(4).fill({ lines: 1, overflows: false }));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('Authenticator setup · the long key wraps inside its card at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(`${storybook}/iframe.html?id=components-loginscreen--two-factor-setup-code-empty-qr&viewMode=story`);
  await waitForStoryRendered(page);
  const key = page.locator('.passflow-2fa-secret-code');
  await expect(key).toHaveText(/^\w{32}$/);
  expect(await key.evaluate((code) => code.scrollWidth <= code.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

const cases: [string, Theme][] = [
  ...['TwoFactorRecoveryCodes', 'TwoFactorRecoveryCodesBusy', 'TwoFactorRecoveryCodesError'].flatMap((story) =>
    (['Light', 'Dark'] as const).map((theme): [string, Theme] => [story, theme]),
  ),
  ['TwoFactorRecoveryCodesWithoutDownload', 'Light'],
  // The story fixes its own theme.
  ['TwoFactorRecoveryCodesDarkTheme', 'Dark'],
];

for (const [story, theme] of cases) {
  test(`Recovery codes · ${story} · ${theme} · the shown-once notice is neutral, not an error`, async ({ page }) => {
    await openStory(page, story, theme);
    const note = page.getByRole('note');
    await expect(note).toHaveText(notice);
    await expect(note.locator('img')).toHaveCount(0);

    await expect.poll(() => matches(page, '.passflow-2fa-notice-text', '--passflow-secondary-text-color')).toBe(true);
    expect(await matches(page, '.passflow-2fa-notice-text', '--passflow-warning')).toBe(false);

    const copy = page.getByRole('button', { name: 'Copy', exact: true });
    await expect(copy).toBeVisible();
    const download = page.getByRole('button', { name: 'Download', exact: true });
    // Secondary actions are text links: no border, no fill, and smaller than the primary button under them.
    const next = page.getByRole('button', { name: story.endsWith('Busy') ? 'Finishing sign-in…' : 'Continue', exact: true });
    await expect(next).toBeVisible();
    const nextHeight = (await next.boundingBox())?.height ?? 0;
    for (const link of story.endsWith('WithoutDownload') ? [copy] : [copy, download]) {
      await expect(link).toHaveCSS('border-top-width', '0px');
      await expect(link).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      expect((await link.boundingBox())?.height ?? 0).toBeLessThan(nextHeight);
    }
    // A state built without the download props shows Copy alone.
    await expect(download).toHaveCount(
      story.endsWith('WithoutDownload') ? 0 : 1,
    );
    if (story.endsWith('Error')) {
      await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
      await expect.poll(() => matches(page, '.passflow-form-error-text', '--passflow-warning')).toBe(true);
    }
  });
}
