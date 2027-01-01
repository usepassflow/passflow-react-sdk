import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { contrast, drawn } from './colour.helpers';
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
  ['OptionLoading', 'option-loading', 'Email me a code', true],
  ['OptionPressedDisabled', 'option-pressed-disabled', 'Authenticator app Enter the code from your authenticator app', true],
  ['OptionDescribed', 'option-described', 'Passkey Confirm with your device', false],
] as const;

/**
 * Opens a story of the dark theme and waits for its settled look. <html> can wear the default light class first, so the
 * dark class comes before the wait for the story and its running colour transitions.
 */
const openDark = async (page: Page, id: string, globals = '') => {
  await page.goto(`http://localhost:6107/iframe.html?id=${id}&viewMode=story${globals}`);
  await page.locator('html.storybook-passflow-dark').waitFor({ state: 'attached' });
  await waitForStoryRendered(page);
};

test('an option that loads keeps its height and its label in place, with the spinner at the end', async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--all-buttons&viewMode=story');
  await waitForStoryRendered(page);
  const option = (name: string) => page.getByRole('region', { name, exact: true }).getByRole('button');
  const boxes = async (name: string) => {
    const row = await option(name).boundingBox();
    const label = await option(name).locator('.passflow-button__option-label').boundingBox();
    if (!row || !label) throw new Error(`${name} is not drawn`);
    return { row, label };
  };
  const idle = await boxes('Option');
  const loading = await boxes('OptionLoading');
  expect(loading.row.height).toBe(idle.row.height);
  expect(loading.label.x - loading.row.x).toBe(idle.label.x - idle.row.x);
  const spinner = option('OptionLoading').locator('.passflow-button__spinner');
  await spinner.evaluate((element) => {
    element.style.animation = 'none';
  });
  const box = await spinner.boundingBox();
  if (!box) throw new Error('The spinner is not drawn');
  expect(box.x).toBeGreaterThan(loading.label.x + loading.label.width);
  expect(box.y + box.height / 2).toBeCloseTo(loading.row.y + loading.row.height / 2, 0);
});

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
      if (id.endsWith('-loading')) {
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
  await openDark(page, 'components-button--link-disabled-dark');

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

const colours = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return { fill: style.backgroundColor, label: style.color };
  });

test('a disabled primary button keeps a readable label on the dark theme, on a fill unlike the enabled one', async ({
  page,
}) => {
  await openDark(page, 'components-button--primary-disabled-dark');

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
  await openDark(page, 'components-upgradedialog--challenge', '&globals=theme:Dark');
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

test("the warning button takes an app's own warning colour", async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--warning&viewMode=story');
  await waitForStoryRendered(page);
  await page.evaluate(() => document.documentElement.style.setProperty('--passflow-warning', '#7a1fa2'));
  await waitForStoryRendered(page);
  await expect(page.getByRole('button', { name: 'Delete account' })).toHaveCSS('background-color', 'rgb(122, 31, 162)');
});

for (const variant of ['primary', 'warning', 'dark'] as const) {
  test(`a disabled ${variant} button reads on a dark theme with light input colours`, async ({ page }) => {
    await openDark(page, `components-button--${variant}`, '&globals=theme:Dark');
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
    secondary: [''],
  }[variant]) {
    for (const [theme, lightInputs] of [
      ['the dark theme', false],
      ['a dark theme with light input colours', true],
    ] as const) {
      test(`${variant} ${extra} reads on ${theme} at rest, under the pointer and disabled`, async ({ page }) => {
        await openDark(page, `components-button--${variant}-dark`);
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

for (const [id, name] of [
  ['components-button--provider-dark', 'Continue with Google'],
  ['components-loginscreen--sso-entry-dark-theme', 'Acme'],
] as const) {
  test(`the provider button of ${id} reads on the dark theme at rest, with focus and under the pointer`, async ({ page }) => {
    await openDark(page, id);
    const button = page.getByRole('button', { name, exact: true });
    // The text element itself: on the login screen it has a colour of its own.
    const label = page.getByText(name, { exact: true });
    const reads = async () => {
      const look = await drawn(label);
      const { surface } = await drawn(button);
      expect(contrast(look.label, surface)).toBeGreaterThanOrEqual(4.5);
      return surface;
    };

    const rest = await reads();
    await button.focus();
    await waitForStoryRendered(page);
    expect(await button.evaluate((element) => element.matches(':focus-visible'))).toBe(true);
    expect(await reads()).not.toBe(rest);
    await button.blur();
    await hover(page, button);
    expect(await reads()).not.toBe(rest);
  });
}

test('the provider button keeps its colours on the light theme', async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--provider&viewMode=story');
  await waitForStoryRendered(page);
  const button = page.getByRole('button', { name: 'Continue with Google' });

  expect((await colours(button)).fill).toBe('rgb(248, 249, 251)');
  await hover(page, button);
  // The story has no card, and `drawn` needs a solid colour behind the button.
  await page.evaluate(() => {
    document.body.style.backgroundColor = 'white';
  });
  // The hover fill is mixed from the label and the fill, so each channel may be 2 away from the grey of the other buttons.
  const channels = (await drawn(button)).surface.match(/\d+/g)?.map(Number) ?? [];
  expect(channels).toHaveLength(3);
  for (const [index, grey] of [243, 245, 247].entries()) {
    expect(Math.abs((channels[index] ?? 0) - grey)).toBeLessThanOrEqual(2);
  }
});

test('a provider button with a dark fill of its own reads on a light theme at rest, with focus and under the pointer', async ({
  page,
}) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-loginscreen--sso-entry-with-provider&viewMode=story');
  await waitForStoryRendered(page);
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--passflow-federated_button_background_color', '#1f2937');
    document.documentElement.style.setProperty('--passflow-federated_button_text_color', '#ffffff');
  });
  await waitForStoryRendered(page);
  const button = page.getByRole('button', { name: 'Acme', exact: true });
  const label = page.getByText('Acme', { exact: true });
  const reads = async () => {
    const { surface } = await drawn(button);
    expect.soft(contrast((await drawn(label)).label, surface)).toBeGreaterThanOrEqual(4.5);
    return surface;
  };

  const rest = await reads();
  expect(rest).toBe('rgb(31, 41, 55)');
  await button.focus();
  await waitForStoryRendered(page);
  expect(await button.evaluate((element) => element.matches(':focus-visible'))).toBe(true);
  expect(await reads()).not.toBe(rest);
  await button.blur();
  await hover(page, button);
  expect(await reads()).not.toBe(rest);
});

for (const [id, name] of [
  ['components-twofactorpreferredmethod--failed', 'Try again'],
  ['components-button--secondary', 'Use another way'],
  ['components-button--outlined', 'Use another way'],
] as const) {
  test(`the button of ${id} reads on a dark page with no Passflow theme`, async ({ page }) => {
    await page.goto(`http://localhost:6107/iframe.html?id=${id}&viewMode=story`);
    await waitForStoryRendered(page);
    // The host page is dark, and nothing sets --passflow-color-scheme.
    await page.evaluate(() => {
      document.documentElement.style.colorScheme = 'dark';
      document.body.style.backgroundColor = '#121212';
    });
    await waitForStoryRendered(page);
    const button = page.getByRole('button', { name, exact: true });
    const reads = async () => {
      const look = await drawn(button);
      expect(look.card).toBe('rgb(18, 18, 18)');
      expect(contrast(look.label, look.surface)).toBeGreaterThanOrEqual(4.5);
    };

    await reads();
    await hover(page, button);
    await reads();
  });
}

test("an app's own button draws the actions, and a provider's, a list's and a quiet button stay ours", async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-button--replaced&viewMode=story');
  await waitForStoryRendered(page);
  const buttonIn = (name: string) => page.getByRole('region', { name, exact: true }).getByRole('button');
  for (const name of ['Primary', 'PrimaryLoading', 'Outlined', 'Warning', 'Link']) {
    await expect.soft(buttonIn(name)).toHaveClass(/^storybook-own-button /);
  }
  await expect(buttonIn('PrimaryLoading')).toBeDisabled();
  await expect(buttonIn('Warning')).toHaveCSS('background-color', 'rgb(180, 35, 24)');
  for (const name of ['Provider', 'Option', 'Clean']) await expect.soft(buttonIn(name)).toHaveClass(/^passflow-button /);
});

test("a form with an app's own button and text field sends, shows the error and takes the focus back", async ({ page }) => {
  await page.goto('http://localhost:6107/iframe.html?id=components-fieldtext--replaced-in-form&viewMode=story');
  await waitForStoryRendered(page);
  const field = page.getByRole('textbox', { name: 'Work email' });
  const send = page.getByRole('button', { name: 'Continue' });
  await expect(field).toHaveClass('storybook-own-field');
  await expect(field).toBeFocused();
  await expect(send).toBeDisabled();

  await field.fill('ada@example.test');
  await send.click();
  await expect(send).toBeDisabled();
  await expect(page.getByRole('alert')).toHaveText('No company sign-in for this address.');
  await expect(field).toHaveAttribute('data-invalid', 'true');
  await expect(field).toHaveAccessibleDescription('No company sign-in for this address.');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('ada@example.test');
});
