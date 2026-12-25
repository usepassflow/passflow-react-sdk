import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

const states = [
  ['Primary', 'primary', 'Verify', false],
  ['PrimaryDisabled', 'primary-disabled', 'Verify', true],
  ['Secondary', 'secondary', 'Use another way', false],
  ['Outlined', 'outlined', 'Use another way', false],
  ['Warning', 'warning', 'Delete account', false],
  ['Clean', 'clean', 'Cancel', false],
  ['CleanAriaDisabled', 'clean-aria-disabled', 'Resend code', true],
  ['Link', 'link', 'Use recovery code', false],
  ['LinkDisabled', 'link-disabled', 'Use recovery code', true],
  ['Dark', 'dark', 'Continue', false],
  ['Provider', 'provider', 'Continue with Google', false],
  ['PrimaryLoading', 'primary-loading', 'Signing in…', true],
  ['DarkLoading', 'dark-loading', 'Sign In with a Passkey', true],
  ['Small', 'small', '+', false],
  ['Medium', 'medium', 'Save', false],
  ['Option', 'option', 'Authenticator app', false],
  ['OptionMultiline', 'option-multiline', 'Authenticator app Enter the code from your authenticator app', false],
  ['OptionPressed', 'option-pressed', 'Recovery code Enter one of your single-use recovery codes', false],
  ['OptionUnpressed', 'option-unpressed', 'Passkey Confirm with your device', false],
  ['OptionDisabled', 'option-disabled', 'SMS code Enter the code we texted you', true],
  ['OptionPressedDisabled', 'option-pressed-disabled', 'Authenticator app Enter the code from your authenticator app', true],
  ['OptionDescribed', 'option-described', 'Passkey Confirm with your device', false],
] as const;

test('REQ-19 Button · every variant exposes its advertised accessible state', async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--all-buttons&viewMode=story');
  await waitForStoryRendered(page);

  for (const [name, id, label, disabled] of states) {
    await test.step(name, async () => {
      const button = page.getByRole('region', { name, exact: true }).getByRole('button', { name: label, exact: true });
      await expect.soft(button).toBeVisible();
      if (disabled) await expect.soft(button).toBeDisabled();
      else await expect.soft(button).toBeEnabled();

      if (id === 'clean-aria-disabled') {
        await expect.soft(button).toHaveAttribute('aria-disabled', 'true');
        await button.focus();
        await expect.soft(button).toBeFocused();
      }
      if (id === 'option-pressed' || id === 'option-pressed-disabled') {
        await expect.soft(button).toHaveAttribute('aria-pressed', 'true');
      }
      if (id === 'primary-loading' || id === 'dark-loading') {
        await expect.soft(button).toHaveAttribute('aria-busy', 'true');
        await expect.soft(button).toHaveAttribute('aria-disabled', 'true');
        await expect.soft(button).not.toHaveAttribute('disabled');
        await expect.soft(button.locator('.passflow-button__spinner')).toBeVisible();
        await button.focus();
        await expect.soft(button).toBeFocused();
      }
      if (id === 'option-unpressed') await expect.soft(button).toHaveAttribute('aria-pressed', 'false');
    });
  }
});

test('a disabled link is visibly fainter than an enabled one on the dark theme', async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--link-disabled-dark&viewMode=story');
  await waitForStoryRendered(page);

  const enabled = page.getByRole('button', { disabled: false });
  const disabled = page.getByRole('button', { disabled: true });
  await expect(enabled).toHaveCount(1);
  await expect(disabled).toHaveCount(1);

  const opacity = (locator: typeof enabled) => locator.evaluate((element) => Number(getComputedStyle(element).opacity));
  expect(await opacity(enabled)).toBe(1);
  expect(await opacity(disabled)).toBeLessThanOrEqual(0.6);
  // Both keep the link colour: the disabled one is the same link, dimmed.
  const colour = (locator: typeof enabled) => locator.evaluate((element) => getComputedStyle(element).color);
  expect(await colour(disabled)).toBe(await colour(enabled));
});

/** The WCAG contrast ratio of two computed `rgb(…)` colours. */
const contrast = (a: string, b: string): number => {
  const luminance = (colour: string) => {
    const [r = 0, g = 0, bl = 0] = (colour.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((c) => {
      const v = Number(c) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

const colours = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return { fill: style.backgroundColor, label: style.color };
  });

/** The button's colours as drawn: each one painted over everything behind it, so a see-through fill counts as what shows. */
const drawn = (locator: Locator) =>
  locator.evaluate((element) => {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('expected a canvas');
    // The canvas also reads `color(srgb …)`, the computed form of a mixed colour.
    const paint = (layers: string[]) => {
      for (const layer of layers) {
        context.fillStyle = layer;
        context.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return `rgb(${r}, ${g}, ${b})`;
    };
    const style = getComputedStyle(element);
    const behind: string[] = [];
    for (let node = element.parentElement; node; node = node.parentElement) {
      behind.unshift(getComputedStyle(node).backgroundColor);
    }
    behind.unshift('white');
    const fill = [...behind, style.backgroundColor];
    return {
      card: paint(behind),
      surface: paint(fill),
      label: paint([...fill, style.color]),
      edge: style.borderTopWidth === '0px' ? undefined : paint([...fill, style.borderTopColor]),
    };
  });

test('a disabled primary button keeps a readable label on the dark theme, on a fill unlike the enabled one', async ({
  page,
}) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--primary-disabled-dark&viewMode=story');
  await waitForStoryRendered(page);
  await page.locator('html.storybook-passflow-dark').waitFor({ state: 'attached' });

  const disabled = await drawn(page.getByRole('button', { name: 'Verify' }));
  const enabled = await drawn(page.getByRole('button', { name: 'Continue' }));
  expect(contrast(disabled.label, disabled.surface)).toBeGreaterThanOrEqual(4.5);
  expect(disabled.surface).not.toBe(enabled.surface);
});

test('a disabled primary button on the light theme keeps its grey fill and white label', async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--primary-disabled&viewMode=story');
  await waitForStoryRendered(page);

  expect(await colours(page.getByRole('button', { name: 'Verify' }))).toEqual({
    fill: 'rgb(191, 191, 191)',
    label: 'rgb(255, 255, 255)',
  });
});

test("the step-up dialog's disabled Verify reads on the dark theme", async ({ page }) => {
  await page.goto(
    'http://localhost:6107/iframe.html?id=components-upgradedialog--challenge&viewMode=story&globals=theme:Dark',
  );
  await page.locator('html.storybook-passflow-dark').waitFor({ state: 'attached' });
  const verify = page.getByRole('dialog').getByRole('button', { name: 'Verify', exact: true });
  await expect(verify).toBeDisabled();

  const { surface, label } = await drawn(verify);
  expect(contrast(label, surface)).toBeGreaterThanOrEqual(4.5);
});

/** Gives the theme the light input colours the server's own dark style starts with. */
const lightenInputs = (page: Page) =>
  page.evaluate(() => {
    for (const name of ['background', 'border']) {
      document.documentElement.style.setProperty(`--passflow-input-${name}-color`, '#F3F5F7');
    }
  });

for (const variant of ['primary', 'warning', 'dark'] as const) {
  test(`a disabled ${variant} button reads on a dark theme with light input colours`, async ({ page }) => {
    await page.goto(
      `http://localhost:6107/iframe.html?id=components-button--${variant}&viewMode=story&globals=theme:Dark`,
    );
    await page.locator('html.storybook-passflow-dark').waitFor({ state: 'attached' });
    await lightenInputs(page);
    const button = page.locator('#storybook-root').getByRole('button');
    await button.evaluate((element) => {
      element.setAttribute('disabled', '');
      element.parentElement?.style.setProperty('background-color', 'var(--passflow-card-color)');
    });
    await waitForStoryRendered(page);

    const { card, surface, label } = await drawn(button);
    expect(card).toBe('rgb(27, 31, 38)');
    expect(surface).not.toBe(card);
    expect(contrast(label, surface)).toBeGreaterThanOrEqual(4.5);
  });
}

const white = 'rgb(255, 255, 255)';
const border = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).borderTopColor);

/** Hovers the button and waits until its colours have arrived. */
const hover = async (page: Page, button: Locator) => {
  await button.hover();
  await waitForStoryRendered(page);
};

for (const variant of ['outlined', 'secondary'] as const) {
  // Some screens add a class of their own to these buttons, with colours of its own.
  for (const extra of {
    outlined: ['', 'passflow-button-passwordless--active', 'passflow-verify-otp-button'],
    secondary: ['', 'passflow-button-resend-magic-link'],
  }[variant]) {
    for (const [theme, lightInputs] of [
      ['the dark theme', false],
      ['a dark theme with light input colours', true],
    ] as const) {
      test(`${variant} ${extra} reads on ${theme} at rest, under the pointer and disabled`, async ({ page }) => {
        await page.goto(`http://localhost:6107/iframe.html?id=components-button--${variant}-dark&viewMode=story`);
        await page.locator('html.storybook-passflow-dark').waitFor({ state: 'attached' });
        const enabled = page.getByRole('button', { name: 'Continue' });
        const disabled = page.getByRole('button', { name: 'Use another way' });
        if (lightInputs) await lightenInputs(page);
        if (extra) {
          for (const button of [enabled, disabled]) await button.evaluate((element, name) => element.classList.add(name), extra);
        }
        await waitForStoryRendered(page);

        const reads = async (button: Locator) => {
          const look = await drawn(button);
          expect(look.card).toBe('rgb(27, 31, 38)');
          expect(contrast(look.label, look.surface)).toBeGreaterThanOrEqual(4.5);
          // The one-time-code button has no border: its fill marks it, checked below.
          if (look.edge) expect(contrast(look.edge, look.card)).toBeGreaterThan(1.15);
          return look;
        };
        const rest = await reads(enabled);
        const off = await reads(disabled);
        if (extra === 'passflow-verify-otp-button') expect(contrast(rest.surface, rest.card)).toBeGreaterThan(1.15);
        else expect(rest.surface).toBe(rest.card);
        expect(off.surface).toBe(off.card);
        expect(off.label).not.toBe(rest.label);
        await hover(page, enabled);
        const hovered = await reads(enabled);
        expect(hovered.label).toBe(rest.label);
        expect(hovered.surface).not.toBe(rest.surface);
        await hover(page, disabled);
        expect((await reads(disabled)).label).toBe(off.label);
      });
    }
  }
}

for (const [variant, rest, hovered] of [
  [
    'outlined',
    { fill: white, label: 'rgb(30, 30, 30)', edge: 'rgb(243, 245, 247)' },
    { fill: 'rgb(243, 245, 247)', label: 'rgb(30, 30, 30)', edge: 'rgb(243, 245, 247)' },
  ],
  [
    'secondary',
    { fill: white, label: 'rgb(12, 89, 221)', edge: 'rgb(12, 89, 221)' },
    { fill: white, label: 'rgb(12, 89, 221)', edge: 'rgb(12, 89, 221)' },
  ],
] as const) {
  test(`the ${variant} button keeps its colours on the light theme`, async ({ page }) => {
    await page.goto(`http://localhost:6107/iframe.html?id=components-button--${variant}&viewMode=story`);
    await waitForStoryRendered(page);
    const button = page.getByRole('button', { name: 'Use another way' });
    const look = async () => ({ ...(await colours(button)), edge: await border(button) });

    expect(await look()).toEqual(rest);
    await hover(page, button);
    expect(await look()).toEqual(hovered);
    await button.evaluate((element) => element.setAttribute('disabled', ''));
    await waitForStoryRendered(page);
    expect(await look()).toEqual({ fill: white, label: 'rgb(191, 191, 191)', edge: 'rgb(243, 245, 247)' });
  });
}
