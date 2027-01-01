import type { Locator, Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, errorBody, jwt, password } from './email-verification.helpers';
import appSettings from './responses/app-settings-default.json';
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

test('LoginButton · the error on the app page stays the default red when a login theme with a dark card lightens the red', async ({
  page,
}) => {
  await openStory(page, 'sign-out-failed');
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--passflow-theme-warning', 'var(--passflow-warning-light)');
    document.documentElement.style.setProperty('--passflow-theme-warning-fill', 'var(--passflow-warning-default)');
  });
  await expect(page.locator('.passflow-login-button-error')).toHaveCSS('color', 'rgb(180, 35, 24)');
});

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

  for (const [name, label] of [
    ['SignOutFailed', 'jane@example.com'],
    ['WrappedChildSignOutFailed', 'Continue with Passflow'],
  ] as const) {
    await test.step(`${name} shows the error as an alert beside an enabled button`, async () => {
      await expect.soft(state(name).getByRole('button', { name: label, exact: true })).toBeEnabled();
      await expect.soft(state(name).getByRole('alert')).toHaveText("We couldn't sign you out. Try again.");
    });
  }

  await test.step('No other state has an alert', async () => {
    await expect.soft(page.getByRole('alert')).toHaveCount(2);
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

test.describe('LoginButton in a cookie app whose sign-out or sign-in is refused', () => {
  const failed = "We couldn't sign you out. Try again.";

  const openApp = async (page: Page, search = '') => {
    await page.route('**/app/settings', (route) =>
      route.fulfill({ json: { ...appSettings, pkce_enabled: true, token_delivery: 'cookie', defaults: { redirect: `${appOrigin}/in-app` } } }));
    await page.route('**/auth/login', (route) => route.fulfill({
      json: {
        token_delivery: 'cookie',
        cookies: ['access', 'refresh'],
        id_token: jwt({ type: 'id_token', email: 'mailbox@example.com' }),
        expires_in: 3600,
      },
    }));
    await page.goto(`${appOrigin}/in-app${search}`);
  };

  const signIn = async (page: Page) => {
    await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page.getByRole('button', { name: 'mailbox@example.com', exact: true })).toBeVisible();
  };

  const serverText = 'Do not expose server diagnostics';
  // The number: logout requests before the second click. Core sends one that got no answer once more, in the background.
  const refusals: [string, (route: Route) => Promise<void>, string, number][] = [
    [
      'a 500',
      (route) => route.fulfill({ status: 500, json: errorBody('error.internal', serverText, 500, '/auth/logout') }),
      failed,
      1,
    ],
    ['no network', (route) => route.abort(), failed, 2],
    [
      'an origin that is not allowed',
      (route) =>
        route.fulfill({ status: 403, json: errorBody('error.api.origin.not.allowed', serverText, 403, '/auth/logout') }),
      'This service is not set up correctly. Contact its administrator.',
      1,
    ],
  ];

  for (const [name, refuse, text, sentBefore] of refusals) {
    test(`${name}: shows the error and keeps the user signed in, and the next click clears it`, async ({ page }) => {
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let requests = 0;
      await page.route('**/auth/logout', async (route) => {
        requests += 1;
        if (requests === 1) return refuse(route);
        if (requests <= sentBefore) return route.abort();
        await held;
        return route.fulfill({ status: 204 });
      });
      await openApp(page);
      await signIn(page);
      const button = page.getByRole('button', { name: 'mailbox@example.com', exact: true });
      await expect(page.getByRole('alert')).toHaveCount(0);

      await button.click();
      await expect(page.getByRole('alert')).toHaveText(text);
      await expect(button).toBeEnabled();
      await expect(page.getByText(serverText)).toHaveCount(0);
      await expect.poll(() => requests).toBe(sentBefore);

      await button.click();
      await expect(button).toBeDisabled();
      await expect(page.getByRole('alert')).toHaveCount(0);

      release();
      await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
      expect(requests).toBe(sentBefore + 1);
    });
  }

  test('a sign-in clears the error of a refused hosted sign-in', async ({ page }) => {
    await openApp(page, '?button');
    // The flow's own button is "Sign In".
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('This service is not set up correctly. Contact its administrator.');

    await signIn(page);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

test('LoginButton in a confidential app shows the setup text when the hosted sign-in is refused', async ({ page }) => {
  await page.route('**/app/settings', (route) =>
    route.fulfill({ json: { ...appSettings, pkce_enabled: true, public_client: false } }));
  await page.goto(`${appOrigin}/in-app?button`);
  const button = page.getByRole('button', { name: 'Sign in', exact: true });

  await button.click();
  await expect(page.getByRole('alert')).toHaveText('This service is not set up correctly. Contact its administrator.');
  await expect(button).toBeEnabled();
  // The flow's own sign-in route: the browser did not leave.
  await expect(page).toHaveURL((url) => url.origin === appOrigin && url.pathname === '/in-app/signin');
});

test.describe('LoginButton in an app with PKCE off starts the hosted sign-in with a code challenge', () => {
  const start = async (page: Page, path: string, hasForm: boolean) => {
    await page.route('**/app/settings', (route) =>
      route.fulfill({
        json: { ...appSettings, pkce_enabled: false, public_client: true, defaults: { scopes: ['email', 'profile'] } },
      }));
    await page.route('**/oidc/authorize**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Hosted sign-in</h1>' }));
    await page.goto(appOrigin + path);
    // The form shows only once it has the app's settings.
    await expect(page.getByLabel('Email', { exact: true })).toHaveCount(hasForm ? 1 : 0);

    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hosted sign-in' })).toBeVisible();
    const authorize = new URL(page.url());
    expect(authorize.pathname).toBe('/oidc/authorize');
    expect(authorize.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    return (authorize.searchParams.get('scope') ?? '').split(' ');
  };

  test('with no form on the page, and asks for openid once', async ({ page }) => {
    const scopes = await start(page, '/cookie-app/signin/signin', false);
    expect(scopes.filter((scope) => scope === 'openid')).toHaveLength(1);
  });

  test('after a form has read the app defaults, and adds openid but not offline to them', async ({ page }) => {
    const scopes = await start(page, '/in-app?button', true);
    expect(scopes.sort()).toEqual(['email', 'openid', 'profile']);
  });
});

for (const [name, search, label, prompt] of [
  ["LoginButton with prompt 'create' opens the hosted sign-up", '?create', 'Sign up', ['create']],
  ['LoginButton without a prompt sends none', '', 'Sign in', []],
] as const) {
  test(name, async ({ page }) => {
    await page.route('**/app/settings', (route) => route.fulfill({ json: { ...appSettings, public_client: true } }));
    await page.route('**/oidc/authorize**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Hosted sign-in</h1>' }));
    await page.goto(`${appOrigin}/cookie-app/signin/signin${search}`);

    await page.getByRole('button', { name: label, exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hosted sign-in' })).toBeVisible();
    const authorize = new URL(page.url());
    expect(authorize.pathname).toBe('/oidc/authorize');
    expect(authorize.searchParams.getAll('prompt')).toEqual(prompt);
  });
}
