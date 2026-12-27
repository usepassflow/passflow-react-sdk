import { expect, type Locator, type Page, test } from '@playwright/test';
import { waitForStoryRendered } from './storybook.helpers';

/** The highest contrast of any drawn pixel against the corner pixel, which is the button's background. */
const iconContrast = async (icon: Locator) => {
  const picture = (await icon.screenshot()).toString('base64');
  return icon.evaluate(async (_, data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
    const linear = (at: number) => {
      const value = (pixels[at] ?? 0) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (at: number) => 0.2126 * linear(at) + 0.7152 * linear(at + 1) + 0.0722 * linear(at + 2);
    const background = luminance(0);
    let highest = 1;
    for (let start = 0; start < pixels.length; start += 4) {
      const pixel = luminance(start);
      highest = Math.max(highest, (Math.max(background, pixel) + 0.05) / (Math.min(background, pixel) + 0.05));
    }
    return highest;
  }, picture);
};

const openStory = async (page: Page, story: string, theme: 'Light' | 'Dark') => {
  await page.goto(
    `http://localhost:6107/iframe.html?id=components-providersbox--${story}&viewMode=story&globals=theme:${theme}`,
  );
  await waitForStoryRendered(page);
};

const openLogos = (page: Page, theme: 'Light' | 'Dark') => openStory(page, 'single-color-providers', theme);

const logo = (page: Page, provider: string) =>
  page.getByRole('button', { name: provider, exact: true }).locator('.passflow-icon');

const expectLogosStandOut = async (page: Page) => {
  for (const provider of ['Apple', 'GitHub', 'X']) {
    // 3:1 is the least contrast WCAG 1.4.11 allows for an icon.
    expect(await iconContrast(logo(page, provider)), provider).toBeGreaterThanOrEqual(3);
  }
};

for (const { theme, forcedColors } of [
  { theme: 'Light', forcedColors: 'none' },
  { theme: 'Dark', forcedColors: 'none' },
  { theme: 'Light', forcedColors: 'active' },
  { theme: 'Dark', forcedColors: 'active' },
] as const) {
  test(`one-colour provider logos stand out from their button · ${theme} · forced colours ${forcedColors}`, async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors, colorScheme: theme === 'Dark' ? 'dark' : 'light' });
    await openLogos(page, theme);
    await expectLogosStandOut(page);
  });
}

for (const { theme, fill, text } of [
  { theme: 'Light', fill: 'black', text: 'white' },
  { theme: 'Dark', fill: 'white', text: 'black' },
] as const) {
  test(`one-colour provider logos follow an app's own ${fill} provider button · ${theme}`, async ({ page }) => {
    await openLogos(page, theme);
    await page.locator('.passflow-providers-box').evaluate(
      (box: HTMLElement, colors) => {
        box.style.setProperty('--passflow-federated_button_background_color', colors.fill);
        box.style.setProperty('--passflow-federated_button_text_color', colors.text);
      },
      { fill, text },
    );
    await waitForStoryRendered(page);
    await expectLogosStandOut(page);
  });
}

test('in high contrast a logo takes the text colour of buttons, not of the page', async ({ page }) => {
  // Chromium's emulated palette gives ButtonText and CanvasText one colour, so ButtonText gets a colour of its own.
  await page.route('**/*.css', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/\bButtonText\b/gi, 'rgb(0, 255, 255)') });
  });
  await page.emulateMedia({ forcedColors: 'active' });
  await openLogos(page, 'Light');
  await expect(logo(page, 'GitHub')).toHaveCSS('background-color', 'rgb(0, 255, 255)');
});

test('in high contrast the logo of a disabled button is grey like its label', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openStory(page, 'google-pending-many', 'Light');
  const button = page.getByRole('button', { name: 'GitHub' });
  await expect(button).toBeDisabled();
  const labelColor = await button.evaluate((element) => getComputedStyle(element).color);
  await expect(logo(page, 'GitHub')).toHaveCSS('background-color', labelColor);
});

for (const theme of ['Light', 'Dark'] as const) {
  test(`X and the server's own OpenID Connect provider have a name and an icon · ${theme}`, async ({ page }) => {
    for (const story of ['named-for-people', 'named-for-people-icons']) {
      await openStory(page, story, theme);
      for (const name of ['X', 'Another account']) {
        expect(await iconContrast(logo(page, name)), name).toBeGreaterThanOrEqual(3);
      }
      await expect(page.getByRole('button', { name: /twitter|oidc/i })).toHaveCount(0);
    }
  });
}
