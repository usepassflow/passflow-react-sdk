import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

const openStory = async (page: Page, id: string) => {
  await page.goto(`${storybookUrl}/iframe.html?id=components-fieldphone--${id}&viewMode=story`);
  await waitForStoryRendered(page);
  const storyRoot = page.locator('#storybook-root');
  await expect(storyRoot).toBeVisible();
  const input = page.getByLabel('Phone', { exact: true });
  await expect(input).toBeVisible();
  return input;
};

test.use({ timezoneId: 'America/New_York' });

test.describe('FieldPhone starting value', () => {
  test('shows a prefilled number with its country selected', async ({ page }) => {
    const input = await openStory(page, 'prefilled');
    await expect(input).toHaveValue(/^\+44[\d\s]+$/);
    expect((await input.inputValue()).replace(/\D/g, '')).toBe('447700900123');
    await expect(page.getByRole('button', { name: 'Select country, current GB' })).toBeVisible();
  });

  test('starts empty without a value, on the country of the time zone', async ({ page }) => {
    const input = await openStory(page, 'empty');
    expect((await input.inputValue()).replace(/\D/g, '')).toBe('1');
    await expect(page.getByRole('button', { name: 'Select country, current US' })).toBeVisible();
  });
});

const digits = (text: string) => text.replace(/\D/g, '');

/** The last change came with the input itself as `currentTarget`, holding the reported value. */
const expectRealEvent = (page: Page) =>
  expect(page.getByTestId('field-phone-story-event')).toHaveText('change event of the input');

/** The field shows the number with its country, and the form received the same digits. */
const expectNumber = async (page: Page, number: string, country: string) => {
  await expect.poll(async () => digits(await page.getByLabel('Phone', { exact: true }).inputValue())).toBe(digits(number));
  await expect(page.getByRole('button', { name: `Select country, current ${country}` })).toBeVisible();
  expect(digits(await page.getByTestId('field-phone-story-value').innerText())).toBe(digits(number));
  await expectRealEvent(page);
};

test.describe('FieldPhone paste', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  const paste = async (page: Page, text: string) => {
    await page.evaluate((value) => navigator.clipboard.writeText(value), text);
    await page.keyboard.press('ControlOrMeta+V');
  };

  for (const [pasted, number, country] of [
    ['+14155552671', '+14155552671', 'US'],
    [' +1 (415) 555-2671', '+14155552671', 'US'],
    ['+447700900123', '+447700900123', 'GB'],
    ['+4930123456789', '+4930123456789', 'DE'],
  ] as const) {
    test(`"${pasted}" replaces the prefilled dial code`, async ({ page }) => {
      const input = await openStory(page, 'empty');
      await input.press('End');
      await paste(page, pasted);
      await expectNumber(page, number, country);
    });
  }

  test('a number with its dial code but no "+" does not double it', async ({ page }) => {
    const input = await openStory(page, 'empty');
    await input.press('End');
    await paste(page, '14155552671');
    await expectNumber(page, '+14155552671', 'US');
  });

  test('calls the onPaste of the app, which can refuse the paste', async ({ page }) => {
    const input = await openStory(page, 'refuses-paste');
    await input.press('End');
    const before = await input.inputValue();
    await paste(page, '+447700900123');
    await expect(page.getByTestId('field-phone-story-pasted')).toHaveText('+447700900123');
    await expect(input).toHaveValue(before);
    // Nothing is selected for the paste either: what is typed next goes at the end.
    await input.pressSequentially('4');
    expect(digits(await input.inputValue())).toBe('14');
  });

  test('an international number replaces another number', async ({ page }) => {
    const input = await openStory(page, 'prefilled');
    await input.press('End');
    await paste(page, '+14155552671');
    await expectNumber(page, '+14155552671', 'US');
  });

  test('a national number goes after the dial code', async ({ page }) => {
    const input = await openStory(page, 'empty');
    await input.press('End');
    await paste(page, '(415) 555-2671');
    await expectNumber(page, '+14155552671', 'US');
  });
});

test.describe('FieldPhone value set at once', () => {
  /** What browser autofill does: sets the value and fires a plain input event. */
  const autofill = (input: Locator, value: string) =>
    input.evaluate((element, text) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, text);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);

  for (const [value, number, country] of [
    ['+14155552671', '+14155552671', 'US'],
    ['+447700900123', '+447700900123', 'GB'],
    ['4155552671', '+14155552671', 'US'],
    ['14155552671', '+14155552671', 'US'],
  ] as const) {
    test(`browser autofill of ${value}`, async ({ page }) => {
      await autofill(await openStory(page, 'empty'), value);
      await expectNumber(page, number, country);
    });
  }

  test('a number inserted whole, as a keyboard suggestion does', async ({ page }) => {
    const input = await openStory(page, 'empty');
    await input.fill('+447700900123');
    await expectNumber(page, '+447700900123', 'GB');
  });
});

test('FieldPhone typing a national number, then correcting it', async ({ page }) => {
  const input = await openStory(page, 'empty');
  await input.press('End');
  await input.pressSequentially('4155552672');
  await input.press('Backspace');
  await input.pressSequentially('1');
  await expectNumber(page, '+14155552671', 'US');
});

test.describe('FieldPhone country switch', () => {
  test('reports the new number to the form once, and each keystroke once', async ({ page }) => {
    const input = await openStory(page, 'prefilled');
    const received = page.getByTestId('field-phone-story-value');
    const changes = page.getByTestId('field-phone-story-changes');
    await expect(received).toHaveText('+447700900123');
    await expect(changes).toHaveText('0');

    await page.getByRole('button', { name: 'Select country, current GB' }).click();
    await page.locator('[role="option"][title="Germany"]').click();

    await expect(page.getByRole('button', { name: 'Select country, current DE' })).toBeVisible();
    await expect(input).toHaveValue(/^\+49\s?$/);
    await expect(received).toHaveText(await input.inputValue());
    await expect(changes).toHaveText('1');
    await expectRealEvent(page);

    await input.press('End');
    await input.pressSequentially('3');
    expect(digits(await input.inputValue())).toBe('493');
    await expect(received).toHaveText(await input.inputValue());
    await expect(changes).toHaveText('2');
  });
});
