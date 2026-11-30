import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

async function openStory(page: Page, id: string) {
  await page.goto(`${storybookUrl}/iframe.html?id=components-loginbutton--${id}&viewMode=story`);
  await waitForStoryRendered(page);
}

type Look = { backgroundColor: string; color: string; borderRadius: string; fontFamily: string; outlineColor: string };

/**
 * Resolves the given declarations on a probe element placed inside `host`, so the
 * expectation is the browser's own computed value of the host's variables.
 */
async function resolveInside(host: Locator, declarations: Partial<Record<keyof Look, string>>): Promise<Look> {
  return host.evaluate((element, decl) => {
    const probe = document.createElement('div');
    for (const [property, value] of Object.entries(decl)) {
      probe.style.setProperty(property.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), value as string);
    }
    probe.style.setProperty('outline-style', 'solid');
    element.append(probe);
    const style = getComputedStyle(probe);
    const look = {
      backgroundColor: style.backgroundColor,
      color: style.color,
      borderRadius: style.borderRadius,
      fontFamily: style.fontFamily,
      outlineColor: style.outlineColor,
    };
    probe.remove();
    return look;
  }, declarations);
}

/**
 * Focuses the button from the keyboard and waits for its look to settle on `expected`. Polled because
 * the fixture's reduced motion gives every `passflow-*` element a 0.01ms transition, so the focus ring
 * reads its start colour in the frame the focus lands.
 */
async function expectLook(page: Page, button: Locator, expected: Look) {
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  await expect
    .poll(() =>
      button.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          backgroundColor: style.backgroundColor,
          color: style.color,
          borderRadius: style.borderRadius,
          fontFamily: style.fontFamily,
          outlineColor: style.outlineColor,
        };
      }),
    )
    .toEqual(expected);
}

test('LoginButton · every state has its name and its state', async ({ page }) => {
  await openStory(page, 'all-login-buttons');
  const state = (name: string) => page.getByRole('region', { name, exact: true });

  await test.step('SignedOut is named "Sign in" and enabled', async () => {
    const button = state('SignedOut').getByRole('button', { name: 'Sign in', exact: true });
    await expect.soft(button).toBeEnabled();
    await expect.soft(button).not.toHaveAttribute('aria-busy');
  });

  await test.step('SignedIn is named by the email and described as signing out', async () => {
    const button = state('SignedIn').getByRole('button', { name: 'jane@example.com', exact: true });
    await expect.soft(button).toBeEnabled();
    await expect.soft(button).toHaveAccessibleDescription('Sign out');
  });

  await test.step('SigningOut keeps the email, and is disabled and busy', async () => {
    const button = state('SigningOut').getByRole('button', { name: 'jane@example.com', exact: true });
    await expect.soft(button).toBeDisabled();
    await expect.soft(button).toHaveAttribute('aria-busy', 'true');
  });

  await test.step('WrappedChild is the button and keeps its own props and content', async () => {
    await expect.soft(state('WrappedChild').getByRole('button')).toHaveCount(1);
    const button = state('WrappedChild').getByRole('button', { name: 'Continue with Passflow', exact: true });
    await expect.soft(button).toHaveClass('app-button');
    await expect.soft(button).toHaveAttribute('data-variant', 'ghost');
    await expect.soft(button).toHaveText('Continue with Passflow');
  });

  await test.step('WrappedChildSigningOut is disabled and busy, and keeps its own props', async () => {
    const button = state('WrappedChildSigningOut').getByRole('button', { name: 'Continue with Passflow', exact: true });
    await expect.soft(button).toBeDisabled();
    await expect.soft(button).toHaveAttribute('aria-busy', 'true');
    await expect.soft(button).toHaveClass('app-button');
    await expect.soft(button).toHaveAttribute('data-variant', 'ghost');
  });

  for (const name of ['ShadcnHslTriplet', 'ShadcnOklchHex', 'ShadcnMissingVariables']) {
    await test.step(`${name} is named "Sign in"`, async () => {
      await expect.soft(state(name).getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
    });
  }
});

test.describe('LoginButton appearance="shadcn"', () => {
  test('reads an older theme whose variables are bare HSL triplets', async ({ page }) => {
    await openStory(page, 'shadcn-hsl-triplet');
    const host = page.getByTestId('shadcn-host');
    const expected = await resolveInside(host, {
      backgroundColor: 'hsl(var(--primary))',
      color: 'hsl(var(--primary-foreground))',
      borderRadius: 'var(--radius)',
      fontFamily: 'var(--font-sans)',
      outlineColor: 'hsl(var(--ring))',
    });
    const passflow = await resolveInside(host, { backgroundColor: 'var(--passflow-primary-color)' });
    expect(expected.backgroundColor).not.toBe(passflow.backgroundColor);

    await expectLook(page, page.getByRole('button', { name: 'Sign in' }), expected);
  });

  test('reads a Tailwind v4 theme whose variables are complete colours (oklch and hex)', async ({ page }) => {
    await openStory(page, 'shadcn-oklch-hex');
    const host = page.getByTestId('shadcn-host');
    const expected = await resolveInside(host, {
      backgroundColor: 'var(--primary)',
      color: 'var(--primary-foreground)',
      borderRadius: 'var(--radius)',
      fontFamily: 'var(--font-sans)',
      outlineColor: 'var(--ring)',
    });
    const passflow = await resolveInside(host, { backgroundColor: 'var(--passflow-primary-color)' });
    expect(expected.backgroundColor).not.toBe(passflow.backgroundColor);

    await expectLook(page, page.getByRole('button', { name: 'Sign in' }), expected);
  });

  test('falls back to the Passflow tokens and the inherited font when the variables are missing', async ({ page }) => {
    await openStory(page, 'shadcn-missing-variables');
    const host = page.getByTestId('shadcn-host');
    const hostFont = await host.evaluate((element) => getComputedStyle(element).fontFamily);
    const expected = await resolveInside(host, {
      backgroundColor: 'var(--passflow-primary-color)',
      color: 'var(--passflow-button-text-color)',
      borderRadius: 'var(--passflow-radius)',
      fontFamily: hostFont,
      outlineColor: 'var(--passflow-focus-color)',
    });
    const passflow = await resolveInside(host, { fontFamily: 'var(--passflow-font-family)' });
    expect(expected.fontFamily).not.toBe(passflow.fontFamily);

    await expectLook(page, page.getByRole('button', { name: 'Sign in' }), expected);
  });
});

test.describe('LoginButton appearance="shadcn" follows a theme switch', () => {
  const colours = (host: Locator) => resolveInside(host, { backgroundColor: 'var(--primary)', color: 'var(--primary-foreground)' });

  /** Polled: the fixture's reduced motion leaves a 0.01ms transition on every `passflow-*` element. */
  const expectColours = async (button: Locator, expected: { backgroundColor: string; color: string }) => {
    await expect
      .poll(() =>
        button.evaluate((element) => {
          const style = getComputedStyle(element);
          return { backgroundColor: style.backgroundColor, color: style.color };
        }),
      )
      .toEqual(expected);
  };

  test('when <html> gets class="dark"', async ({ page }) => {
    await openStory(page, 'shadcn-theme-switch');
    const host = page.getByTestId('shadcn-host');
    const button = page.getByRole('button', { name: 'Sign in' });
    const light = await colours(host);
    await expectColours(button, { backgroundColor: light.backgroundColor, color: light.color });

    await page.evaluate(() => document.documentElement.classList.add('dark'));
    const dark = await colours(host);
    expect(dark.backgroundColor).not.toBe(light.backgroundColor);
    expect(dark.color).not.toBe(light.color);
    await expectColours(button, { backgroundColor: dark.backgroundColor, color: dark.color });
  });

  test('when prefers-color-scheme turns dark', async ({ page }) => {
    await openStory(page, 'shadcn-theme-switch');
    const host = page.getByTestId('shadcn-host');
    const button = page.getByRole('button', { name: 'Sign in' });
    const light = await colours(host);
    await expectColours(button, { backgroundColor: light.backgroundColor, color: light.color });

    await page.emulateMedia({ colorScheme: 'dark' });
    const dark = await colours(host);
    expect(dark.backgroundColor).not.toBe(light.backgroundColor);
    expect(dark.color).not.toBe(light.color);
    await expectColours(button, { backgroundColor: dark.backgroundColor, color: dark.color });
  });
});
