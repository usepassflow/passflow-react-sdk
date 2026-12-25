import type { BrowserContext, Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

const storybookUrl = 'http://localhost:6107';
const bye = 'https://acme.test/bye';
// The app whose look the screen wears is not the app that asked for the sign-out.
const appQuery = '&app_id=login-app&client_id=third-party';

const logo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' fill='red'/%3E%3C/svg%3E";
const style = {
  background_image: '',
  logo_url: logo,
  custom_css: '#passflow-wrapper { text-indent: 3px; }',
};
const lightStyle = {
  ...style,
  primary_color: '#8a1c4a',
  text_color: '#3b1f00',
  secondary_text_color: '#5c3a10',
  background_color: '#fff4e6',
  card_color: '#ffffff',
  button_text_color: '#ffffff',
};
const darkStyle = {
  ...style,
  primary_color: '#7fd1ff',
  text_color: '#f2f5f7',
  secondary_text_color: '#c5d0da',
  background_color: '#101820',
  card_color: '#1b2733',
  button_text_color: '#00131f',
};
const light = { background: 'rgb(255, 244, 230)', text: 'rgb(59, 31, 0)', primary: 'rgb(138, 28, 74)' };
const dark = { background: 'rgb(16, 24, 32)', text: 'rgb(242, 245, 247)', primary: 'rgb(127, 209, 255)' };

const settings = (colorScheme: string) => ({
  login_app_theme: {
    application_name: 'Acme Notes',
    color_scheme: colorScheme,
    remove_passflow_logo: true,
    light_style: lightStyle,
    dark_style: darkStyle,
  },
});

type Answer = (route: Route) => unknown;
const never: Answer = () => undefined;
const failing: Answer = (route) => route.fulfill({ status: 500, json: {} });
const themed =
  (colorScheme: string): Answer =>
  (route) =>
    route.fulfill({ json: settings(colorScheme) });
const html: Answer = (route) => route.fulfill({ contentType: 'text/html', body: 'page' });
const infoBody = { csrf_token: 'csrf-1', app_name: 'Acme Notes', account: 'alex@example.com' };
const signOutInfo: Answer = (route) => route.fulfill({ json: infoBody });
const signOutInfoFor =
  (appId: string): Answer =>
  (route) =>
    route.fulfill({ json: { ...infoBody, app_id: appId } });

const at = (pathname: string) => (url: URL) => url.pathname === pathname;

/** Answers the server's calls in every page of the context, and records the app named by each settings request. */
const mockServer = async (
  context: BrowserContext,
  {
    appSettings = themed('light'),
    info = signOutInfo,
    landing = html,
  }: Partial<Record<'appSettings' | 'info' | 'landing', Answer>> = {},
) => {
  const settingsApps: (string | undefined)[] = [];
  await context.route(at('/app/settings'), (route) => {
    settingsApps.push(route.request().headers()['x-passflow-clientid']);
    return appSettings(route);
  });
  await context.route(at('/oidc/end_session/info'), info);
  await context.route(at('/oidc/end_session'), (route) => route.fulfill({ json: { redirect_url: bye } }));
  await context.route(at('/web/signin'), html);
  await context.route(at('/blank'), html);
  await context.route(bye, landing);
  return settingsApps;
};

const storyUrl = (query: string) =>
  `${storybookUrl}/iframe.html?id=flows-signoutflow--default&viewMode=story&globals=a11y.manual:!true${query}`;

const openScreen = async (page: Page, query = appQuery) => {
  await page.goto(storyUrl(query));
  await waitForStoryRendered(page);
};

/** Opens the screen as the first page of its window, so there is nothing to go back to. */
const openWithoutHistory = async (page: Page, query: string) => {
  await page.goto(`${storybookUrl}/blank`);
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate((url) => void window.open(url), storyUrl(query)),
  ]);
  await waitForStoryRendered(popup);
  expect(await popup.evaluate(() => history.length)).toBe(1);
  return popup;
};

const signOutButton = (page: Page) => page.getByRole('button', { name: 'Sign out', exact: true });
const cancelButton = (page: Page) => page.getByRole('button', { name: 'Cancel', exact: true });
const heading = (page: Page) => page.getByRole('heading', { name: 'Sign out of Acme Notes?' });
const appLogo = (page: Page) => page.getByRole('img', { name: 'Acme Notes logo', exact: true });

/** The colour drawn in the top left corner of the screen. */
const backgroundColor = (page: Page) =>
  page.locator('#passflow-wrapper').evaluate((wrapper) => {
    const { left, top } = wrapper.getBoundingClientRect();
    let element = document.elementFromPoint(left + 2, top + 2);
    while (element && getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)') element = element.parentElement;
    return element ? getComputedStyle(element).backgroundColor : null;
  });

/** What every state shares once the info has answered. */
const expectAppLook = async (page: Page, colours: typeof light) => {
  await expect.poll(() => backgroundColor(page)).toBe(colours.background);
  await expect(appLogo(page)).toBeVisible();
  await expect(appLogo(page)).toHaveAttribute('src', logo);
  await expect(page.locator('#passflow-wrapper')).toHaveCSS('text-indent', '3px');
  await expect(page.getByText('Powered by')).toHaveCount(0);
};

const expectDefaultLook = async (page: Page) => {
  await expect(page.getByText('Powered by')).toBeVisible();
  await expect(appLogo(page)).toHaveCount(0);
  await expect(page.locator('[data-passflow-style-layer="custom"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--passflow-primary-color'))).toBe('');
};

const expectThemedConfirm = async (page: Page, colours: typeof light) => {
  await expect(page.getByTestId('sign-out-screen')).toBeVisible();
  await expectAppLook(page, colours);
  await expect(heading(page)).toHaveCSS('color', colours.text);
  await expect(signOutButton(page)).toHaveCSS('background-color', colours.primary);
};

const expectAccessible = async (page: Page) => {
  const { violations } = await auditStory(page);
  expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
};

// The page fixture answers /app/settings itself, ahead of the context's routes.
test.beforeEach(({ page }) => page.unrouteAll());

test('the confirm screen wears the light look of app_id, not of client_id, and is accessible', async ({ page, context }) => {
  const settingsApps = await mockServer(context);
  await page.emulateMedia({ colorScheme: 'dark' });
  await openScreen(page);

  await expectThemedConfirm(page, light);
  expect([...new Set(settingsApps)]).toEqual(['login-app']);
  await expectAccessible(page);
});

for (const [scheme, system] of [
  ['dark', 'light'],
  ['system', 'dark'],
] as const) {
  test(`color_scheme ${scheme} on a ${system} system shows the dark look`, async ({ page, context }) => {
    await mockServer(context, { appSettings: themed(scheme) });
    await page.emulateMedia({ colorScheme: system });
    await openScreen(page);

    await expectThemedConfirm(page, dark);
    await expectAccessible(page);
  });
}

for (const [scheme, system, cancelFill] of [
  ['dark', 'light', 'rgba(0, 0, 0, 0)'],
  ['light', 'dark', 'rgb(255, 255, 255)'],
] as const) {
  test(`Cancel follows the app's ${scheme} theme on a ${system} system, and the page keeps its own scheme`, async ({
    page,
    context,
  }) => {
    const answer = Promise.withResolvers<void>();
    await mockServer(context, {
      appSettings: async (route) => {
        await answer.promise;
        await themed(scheme)(route);
      },
    });
    await page.emulateMedia({ colorScheme: system });
    await openScreen(page);
    await expect(cancelButton(page)).toBeVisible();
    const pageScheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    const before = await pageScheme();

    answer.resolve();
    await expectThemedConfirm(page, scheme === 'dark' ? dark : light);
    await expect(cancelButton(page)).toHaveCSS('background-color', cancelFill);
    expect(await pageScheme()).toBe(before);
  });
}

test("the info's app_id wins over the URL's, whose settings are never requested", async ({ page, context }) => {
  const settingsApps = await mockServer(context, { info: signOutInfoFor('field-app') });
  await openScreen(page);

  await expectThemedConfirm(page, light);
  expect([...new Set(settingsApps)]).toEqual(['field-app']);
});

test('the loading state has the default look, and no settings are requested before the info answers', async ({
  page,
  context,
}) => {
  const answer = Promise.withResolvers<void>();
  const settingsApps = await mockServer(context, {
    info: async (route) => {
      await answer.promise;
      await signOutInfoFor('field-app')(route);
    },
  });
  await openScreen(page);

  await expect(page.getByTestId('sign-out-loading')).toBeVisible();
  await expectDefaultLook(page);
  expect(settingsApps).toEqual([]);

  answer.resolve();
  await expectThemedConfirm(page, light);
  expect([...new Set(settingsApps)]).toEqual(['field-app']);
});

test('the info-failed state has the default look, and a retry that succeeds brings the look', async ({ page, context }) => {
  let info = failing;
  const settingsApps = await mockServer(context, { info: (route) => info(route) });
  await openScreen(page);

  await expect(page.getByTestId('sign-out-info-failed')).toBeVisible();
  await expectDefaultLook(page);
  expect(settingsApps).toEqual([]);

  info = signOutInfoFor('field-app');
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expectThemedConfirm(page, light);
  expect([...new Set(settingsApps)]).toEqual(['field-app']);
});

test('the redirecting state wears the look', async ({ page, context }) => {
  // An aborted navigation leaves the current page where it is.
  await mockServer(context, { landing: (route) => route.abort('aborted') });
  await openScreen(page);
  await signOutButton(page).click();

  await expect(page.getByTestId('sign-out-redirecting')).toBeVisible();
  await expectAppLook(page, light);
});

for (const { name, query, info, appSettings, requests } of [
  { name: 'settings answer 500', query: appQuery, info: signOutInfo, appSettings: failing, requests: ['login-app'] },
  { name: 'settings never answer', query: appQuery, info: signOutInfo, appSettings: never, requests: ['login-app'] },
  {
    name: 'there is no app_id',
    query: '&client_id=third-party',
    info: signOutInfo,
    appSettings: themed('light'),
    requests: [],
  },
  {
    name: 'the info says there is no app',
    query: appQuery,
    info: signOutInfoFor(''),
    appSettings: themed('light'),
    requests: [],
  },
]) {
  test(`when ${name} the screen has the default look and signs out`, async ({ page, context }) => {
    const settingsApps = await mockServer(context, { appSettings, info });
    await openScreen(page, query);

    await expect(heading(page)).toBeVisible();
    await expect.poll(() => [...new Set(settingsApps)]).toEqual(requests);
    await expectDefaultLook(page);
    await expect(page.getByRole('alert')).toHaveCount(0);

    await signOutButton(page).click();
    await page.waitForURL(bye);
    expect([...new Set(settingsApps)]).toEqual(requests);
  });
}

test('ui_locales=fr keeps the English screen', async ({ page, context }) => {
  await mockServer(context);
  await openScreen(page, `${appQuery}&ui_locales=fr`);

  await expect(heading(page)).toBeVisible();
  await expect(page.getByText(/Signed in as\s*alex@example\.com/)).toBeVisible();
  await expect(signOutButton(page)).toBeVisible();
  await expect(cancelButton(page)).toBeVisible();
});

for (const { name, query, target } of [
  { name: "app_id's sign-in page", query: appQuery, target: '/web/signin?app_id=login-app' },
  { name: 'the plain sign-in page without app_id', query: '&client_id=third-party', target: '/web/signin' },
]) {
  test(`Cancel with no history opens ${name}`, async ({ page, context }) => {
    await mockServer(context, { info: signOutInfoFor('field-app') });
    const popup = await openWithoutHistory(page, query);
    await cancelButton(popup).click();

    await popup.waitForURL((url) => url.href === `${storybookUrl}${target}`);
  });
}

test('Cancel with history goes back, even while the settings are still being read', async ({ page, context }) => {
  await mockServer(context, { appSettings: never });
  await page.goto(`${storybookUrl}/blank`);
  await openScreen(page);
  await cancelButton(page).click();

  await page.waitForURL(`${storybookUrl}/blank`);
});
