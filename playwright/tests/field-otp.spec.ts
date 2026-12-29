import AxeBuilder from '@axe-core/playwright';
// Coverage map: REQ-1 (REQ-1.1, REQ-1.2, REQ-1.3, REQ-1.4, REQ-1.5, REQ-1.6, REQ-1.7, REQ-1.8, REQ-1.9, REQ-1.10)
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const storyTitle = 'Components/FieldOtp';

const stories = [
  ['Default', 'default', 6],
  ['Partial', 'partial', 6],
  ['Filled', 'filled', 6],
  ['ErrorState', 'error-state', 6],
  ['Disabled', 'disabled', 6],
  ['Alphanumeric', 'alphanumeric', 6],
  ['FourDigits', 'four-digits', 4],
  ['WithLabelFourDigits', 'with-label-four-digits', 4],
] as const;

const openStory = async (page: Page, id: string) => {
  // Storybook's own audit stays off: two audits cannot run on one page at once.
  await page.goto(`${storybookUrl}/iframe.html?id=components-fieldotp--${id}&viewMode=story&globals=a11y.manual:!true`);
  await waitForStoryRendered(page);
  const storyRoot = page.locator('#storybook-root');
  await expect(storyRoot).toBeVisible();
  await expect(storyRoot).not.toBeEmpty();
  // REQ-1.10: Guard against an empty render — assert the input exists before auditing.
  const input = page.getByRole('textbox', { name: 'Verification code' });
  await expect(input).toBeAttached();
  return { storyRoot, input };
};

const auditStory = async (page: Page) => {
  await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeAttached();
  const audit = await new AxeBuilder({ page }).include('#storybook-root').analyze();
  expect(
    audit.passes.some((result) => result.nodes.length > 0),
    'The accessibility audit must evaluate the rendered FieldOtp story',
  ).toBe(true);
  return audit;
};

/**
 * Inspects the rendered visual boxes inside #storybook-root that are hidden
 * from assistive technology (REQ-1.1).
 */
const getHiddenBoxTexts = async (page: Page, expectedLength: number): Promise<string[]> => {
  return page.locator('#storybook-root').evaluate((root, len) => {
    const isHiddenFromAT = (el: Element) => Boolean(el.closest('[aria-hidden="true"]'));

    // Find a container whose direct element children equal `len` and are hidden from AT
    const candidates = Array.from(root.querySelectorAll('*')).filter(
      (el) =>
        el.children.length === len &&
        Array.from(el.children).every((child) => child.tagName !== 'INPUT' && isHiddenFromAT(child)),
    );

    const [firstCandidate] = candidates;
    if (firstCandidate) {
      return Array.from(firstCandidate.children).map((box) => (box.textContent ?? '').trim());
    }

    // Fallback: direct [aria-hidden="true"] box elements inside the OTP root
    const directHidden = Array.from(root.querySelectorAll('[aria-hidden="true"]')).filter(
      (el) => el.children.length === 0 || el.querySelectorAll('[aria-hidden="true"]').length === 0,
    );
    return directHidden.map((box) => (box.textContent ?? '').trim());
  }, expectedLength);
};

test.describe('REQ-1 FieldOtp Storybook catalog and behaviour', () => {
  for (const [exportName, storySlug, expectedLength] of stories) {
    test(`REQ-1.10 FieldOtp · ${exportName} · renders input, ${expectedLength} assistive-tech-hidden boxes, and passes axe audit`, async ({
      page,
      request,
    }) => {
      const response = await request.get(`${storybookUrl}/index.json`);
      expect(response.ok()).toBe(true);
      const index = (await response.json()) as {
        entries: Record<string, { id: string; title: string; type: string }>;
      };
      expect(index.entries[`components-fieldotp--${storySlug}`]).toMatchObject({
        title: storyTitle,
        type: 'story',
      });

      const runtimeErrors: string[] = [];
      page.on('pageerror', (error) => runtimeErrors.push(error.message));

      const { input } = await openStory(page, storySlug);

      // REQ-1.1: Renders exactly ONE real text input
      await expect(page.locator('#storybook-root input')).toHaveCount(1);
      await expect(page.getByRole('textbox')).toHaveCount(1);
      await expect(input).toHaveCount(1);

      // REQ-1.1: Renders `length` visual boxes hidden from assistive tech
      const boxes = await getHiddenBoxTexts(page, expectedLength);
      expect(boxes).toHaveLength(expectedLength);

      // REQ-1.10: Passes axe audit scoped to #storybook-root
      const accessibility = await auditStory(page);
      expect(
        accessibility.violations,
        `${exportName} has accessibility violations:\n${accessibility.violations
          .map((violation) => `${violation.id}: ${violation.help}`)
          .join('\n')}`,
      ).toEqual([]);
      expect(runtimeErrors, `${exportName} emitted browser errors`).toEqual([]);
    });
  }

  test('TEST-1 REQ-1.1 REQ-1.2 REQ-1.3 REQ-1.9 FieldOtp · Default · exposes one real input with autocomplete, id, name, maxlength, numeric inputmode, and aria-labelledby', async ({
    page,
  }) => {
    const { input } = await openStory(page, 'default');

    await expect(input).toHaveAttribute('id', 'field-otp-story');
    await expect(input).toHaveAttribute('name', 'otp');
    await expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(input).toHaveAttribute('inputmode', 'numeric');
    await expect(input).toHaveAttribute('maxlength', '6');
    await expect(input).toHaveAttribute('aria-labelledby', 'field-otp-story-label');
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await expect(input).toBeEnabled();
    await expect(input).toHaveValue('');

    const boxes = await getHiddenBoxTexts(page, 6);
    expect(boxes).toEqual(['', '', '', '', '', '']);
  });

  test('TEST-2 REQ-1.1 REQ-1.4 FieldOtp · Partial · pre-fills the first three boxes left to right', async ({ page }) => {
    const { input } = await openStory(page, 'partial');

    await expect(input).toHaveValue('123');
    const boxes = await getHiddenBoxTexts(page, 6);
    expect(boxes).toEqual(['1', '2', '3', '', '', '']);
  });

  test('TEST-3 REQ-1.1 REQ-1.4 FieldOtp · Filled · displays all six characters across the visual boxes', async ({ page }) => {
    const { input } = await openStory(page, 'filled');

    await expect(input).toHaveValue('123456');
    const boxes = await getHiddenBoxTexts(page, 6);
    expect(boxes).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  test('TEST-4 REQ-1.7 REQ-1.9 FieldOtp · ErrorState · marks input aria-invalid and associates describedBy error message', async ({
    page,
  }) => {
    const { input } = await openStory(page, 'error-state');

    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAttribute('aria-describedby', 'field-otp-story-error');
    await expect(page.locator('#field-otp-story-error')).toHaveText('Wrong code. Try again.');
  });

  test('TEST-5 REQ-1.8 FieldOtp · Disabled · disables the input and rejects typing', async ({ page }) => {
    const { input } = await openStory(page, 'disabled');

    await expect(input).toBeDisabled();
    await expect(input).toHaveValue('12');

    await input.press('3').catch(() => {});
    await page.keyboard.type('3456');
    await expect(input).toHaveValue('12');

    const boxes = await getHiddenBoxTexts(page, 6);
    expect(boxes).toEqual(['1', '2', '', '', '', '']);
  });

  test('TEST-6 REQ-1.3 REQ-1.4 FieldOtp · Alphanumeric · sets inputmode="text" and accepts letters and digits', async ({
    page,
  }) => {
    const { input } = await openStory(page, 'alphanumeric');

    await expect(input).toHaveAttribute('inputmode', 'text');
    await expect(input).toHaveValue('AB3');

    await input.focus();
    await page.keyboard.type('z9K');

    await expect(input).toHaveValue('AB3z9K');
    const boxes = await getHiddenBoxTexts(page, 6);
    expect(boxes).toEqual(['A', 'B', '3', 'z', '9', 'K']);
  });

  test('TEST-7 REQ-1.1 REQ-1.2 REQ-1.6 FieldOtp · FourDigits · renders 4 boxes and never exceeds length 4', async ({
    page,
  }) => {
    const { input } = await openStory(page, 'four-digits');

    await expect(input).toHaveAttribute('maxlength', '4');
    const initialBoxes = await getHiddenBoxTexts(page, 4);
    expect(initialBoxes).toHaveLength(4);

    await input.focus();
    await page.keyboard.type('1234');

    await expect(input).toHaveValue('1234');
    const filledBoxes = await getHiddenBoxTexts(page, 4);
    expect(filledBoxes).toEqual(['1', '2', '3', '4']);

    // Typing on into a full field never makes it longer. input-otp puts the caret on
    // the last box once the field is full, so an extra key may replace that digit
    // (which one depends on keystroke timing); the first three stay.
    await page.keyboard.type('56');
    await expect(input).toHaveValue(/^123\d$/);
    expect(await getHiddenBoxTexts(page, 4)).toHaveLength(4);
  });

  test('FieldOtp · WithLabelFourDigits · four equal boxes span the width of six', async ({ page }) => {
    const drawn = async (id: string, count: number) => {
      await openStory(page, id);
      const boxes = page.locator('.passflow-field-otp');
      await expect(boxes).toHaveCount(count);
      const first = await boxes.first().boundingBox();
      const last = await boxes.last().boundingBox();
      if (!first || !last) throw new Error('expected the boxes to be drawn');
      return { box: first.width, lastBox: last.width, row: last.x + last.width - first.x };
    };

    const six = await drawn('with-label', 6);
    expect(six.box).toBeCloseTo(48, 0);
    const four = await drawn('with-label-four-digits', 4);
    expect(Math.abs(four.row - six.row)).toBeLessThanOrEqual(1);
    expect(Math.abs(four.box - four.lastBox)).toBeLessThanOrEqual(1);
  });

  test('TEST-8 REQ-1.3 FieldOtp · Default · numeric charset rejects letters and accepts digits', async ({ page }) => {
    const { input } = await openStory(page, 'default');

    await input.focus();
    await page.keyboard.type('abcXYZ');
    await expect(input).toHaveValue('');
    expect(await getHiddenBoxTexts(page, 6)).toEqual(['', '', '', '', '', '']);

    await page.keyboard.type('4a2b7c');
    await expect(input).toHaveValue('427');
    expect(await getHiddenBoxTexts(page, 6)).toEqual(['4', '2', '7', '', '', '']);
  });

  test('TEST-9 REQ-1.4 FieldOtp · Default · typing fills boxes left to right and Backspace removes the last character', async ({
    page,
  }) => {
    const { input } = await openStory(page, 'default');

    await input.focus();
    await page.keyboard.type('5');
    await expect(input).toHaveValue('5');
    expect(await getHiddenBoxTexts(page, 6)).toEqual(['5', '', '', '', '', '']);

    await page.keyboard.type('89');
    await expect(input).toHaveValue('589');
    expect(await getHiddenBoxTexts(page, 6)).toEqual(['5', '8', '9', '', '', '']);

    await page.keyboard.press('Backspace');
    await expect(input).toHaveValue('58');
    expect(await getHiddenBoxTexts(page, 6)).toEqual(['5', '8', '', '', '', '']);
  });

  test('TEST-10 REQ-1.5 REQ-1.6 FieldOtp · Default · pasting a whole code fills all boxes at once and caps at length', async ({
    page,
  }) => {
    const { input } = await openStory(page, 'default');

    await input.focus();
    await input.evaluate((el: HTMLInputElement) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', '654321');
      const pasteEvent = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData,
      });
      el.dispatchEvent(pasteEvent);
    });

    await expect(input).toHaveValue('654321');
    expect(await getHiddenBoxTexts(page, 6)).toEqual(['6', '5', '4', '3', '2', '1']);

    // Pasting a string longer than `length` (6) must never exceed `length` characters (REQ-1.5, REQ-1.6)
    await input.press('ControlOrMeta+A');
    await input.evaluate((el: HTMLInputElement) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', '9876543210');
      const pasteEvent = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData,
      });
      el.dispatchEvent(pasteEvent);
    });

    await expect(input).toHaveValue('987654');
    expect((await input.inputValue()).length).toBeLessThanOrEqual(6);
    expect(await getHiddenBoxTexts(page, 6)).toEqual(['9', '8', '7', '6', '5', '4']);
  });
});

// Regression: a code pasted with white space or a dash was dropped without a message.
test.describe('FieldOtp · a real clipboard paste of a code with white space or a dash', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  type ActionEvent = { data: { name: string; args: unknown[] } };
  type StoryWindow = {
    __calls: { name: string; args: unknown[] }[];
    __STORYBOOK_ADDONS_CHANNEL__: { on: (event: string, listener: (event: ActionEvent) => void) => void };
  };

  /** Opens the story with an empty field and records every call of its handlers from here on. */
  const openEmpty = async (page: Page, id: 'default' | 'alphanumeric') => {
    const { input } = await openStory(page, id);
    if ((await input.inputValue()) !== '') {
      await input.focus();
      await input.press('ControlOrMeta+A');
      await input.press('Backspace');
      await expect(input).toHaveValue('');
    }
    await page.evaluate(() => {
      const preview = window as unknown as StoryWindow;
      preview.__calls = [];
      preview.__STORYBOOK_ADDONS_CHANNEL__.on('storybook/actions/action-event', ({ data }) => {
        preview.__calls.push({ name: data.name, args: data.args });
      });
    });
    return input;
  };

  const completions = (page: Page) =>
    page.evaluate(() =>
      (window as unknown as StoryWindow).__calls.filter(({ name }) => /onComplete$/.test(name)).map(({ args }) => args[0]),
    );

  /** Puts the text on the system clipboard and pastes it with the keyboard, as a person does. */
  const paste = async (page: Page, input: ReturnType<Page['getByRole']>, text: string) => {
    await input.focus();
    await page.evaluate((value) => navigator.clipboard.writeText(value), text);
    await input.press('ControlOrMeta+V');
  };

  const nbsp = String.fromCharCode(0xa0);
  const codes = [
    ['a leading space', ' 123456'],
    ['a space in the middle', '123 456'],
    ['a dash in the middle', '123-456'],
    ['a non-breaking space in the middle', `123${nbsp}456`],
    ['an en dash in the middle', `123${String.fromCharCode(0x2013)}456`],
    ['a trailing space', '123456 '],
    ['a trailing line break', '123456\n'],
    ['nothing else', '123456'],
  ] as const;

  for (const story of ['default', 'alphanumeric'] as const) {
    for (const [what, text] of codes) {
      test(`${story} · a code pasted with ${what} fills every box and completes the code`, async ({ page }) => {
        const input = await openEmpty(page, story);

        await paste(page, input, text);

        await expect(input).toHaveValue('123456');
        expect(await getHiddenBoxTexts(page, 6)).toEqual(['1', '2', '3', '4', '5', '6']);
        await expect.poll(() => completions(page)).toEqual(['123456']);
      });
    }

    test(`${story} · a pasted sentence with a code in it is not taken`, async ({ page }) => {
      const input = await openEmpty(page, story);

      await paste(page, input, 'Your code is 123456');

      await expect(input).toHaveValue('');
      expect(await getHiddenBoxTexts(page, 6)).toEqual(['', '', '', '', '', '']);
      expect(await completions(page)).toEqual([]);
    });
  }

  test('a paste of only spaces into a full field leaves the code as it was', async ({ page }) => {
    const { input } = await openStory(page, 'filled');

    await paste(page, input, '   ');
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

    await expect(input).toHaveValue('123456');
    expect(await getHiddenBoxTexts(page, 6)).toEqual(['1', '2', '3', '4', '5', '6']);
  });
});
