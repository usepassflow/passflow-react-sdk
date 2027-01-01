import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { contrast, drawn, strongestRed } from './colour.helpers';
import { jwt } from './email-verification.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { appOrigin, setupPasswordless } from './passwordless-approval.helpers';
import appSettings from './responses/app-settings-default.json';

// The in-app step-up dialog on an app page (/step-up, see src/dev-step-up.tsx) whose own API answers 403 with the
// server's challenge body. The page mounts PassflowFlow under /step-up/auth unless `?flow=0`.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const appId = 'step-up-app';
const unsatisfiableCopy =
  "This action needs a security level that isn't set up for this account. Add a passkey on this device, or contact customer support.";

type Challenge = {
  acr_values?: string;
  max_age?: number;
  available_factors?: string[];
  totp_digits?: number;
  sign_in_required?: boolean;
};
const challenge = (body: Challenge) => ({ status: 403, json: { error: 'upgrade_required', ...body } });
/** The server's whole 403 when only a fresh sign-in can meet the requirement. */
const signInAgain = { status: 403, json: { available_factors: [], error: 'upgrade_required', sign_in_required: true } };

/** How the page's last protected call settled: `sign-in-required`, else its status or the code it rejected with. */
const protectedSettled = (page: Page) => page.evaluate(() => document.documentElement.dataset.protectedResult ?? '');

const dialog = (page: Page) => page.getByTestId('upgrade-dialog');

const signedInOnStepUp = async (
  page: Page,
  protectedReplies: Array<{ status: number; json: unknown }>,
  options: {
    flow?: boolean;
    plain?: boolean;
    cookies?: boolean;
    theme?: Record<string, unknown>;
    refresh?: boolean;
    own?: boolean;
    claims?: object;
  } = {},
) => {
  await setupPasswordless(page, { pkce: false });
  if (options.theme) {
    await page.route('**/app/settings', (route) =>
      route.fulfill({ json: { ...appSettings, active: true, login_app_theme: options.theme } }),
    );
  }
  if (options.cookies) {
    await page.route('**/app/settings', (route) =>
      route.fulfill({ json: { ...appSettings, active: true, pkce_enabled: true, token_delivery: 'cookie' } }),
    );
  }
  await page.addInitScript(
    ({ access, refresh }) => {
      localStorage.setItem('access', access);
      if (refresh) localStorage.setItem('refresh', refresh);
    },
    {
      access: jwt({ type: 'access', aud: [appId], scopes: ['openid'], ...options.claims }),
      refresh: options.refresh === false ? undefined : jwt({ type: 'refresh', aud: [appId] }),
    },
  );
  let calls = 0;
  await page.route('**/api/protected', async (route) => {
    const reply = protectedReplies[Math.min(calls++, protectedReplies.length - 1)];
    await route.fulfill(reply as { status: number; json: unknown });
  });
  await page.goto(
    `${appOrigin}/step-up${options.own ? '?own' : options.plain ? '?flow=0&plain' : options.flow === false ? '?flow=0' : ''}`,
  );
  await expect(page.getByRole('button', { name: 'Load protected' })).toBeVisible();
  return { calls: () => calls };
};

const loadProtected = (page: Page) => page.getByRole('button', { name: 'Load protected' }).click();

/** The commit round of an in-app step-up: `POST /auth/refresh` carrying the proof. */
const commitReplies = async (
  page: Page,
  reply: (index: number) => { status: number; json: unknown; headers?: Record<string, string> },
) => {
  const bodies: Array<Record<string, unknown>> = [];
  await page.route('**/auth/refresh', async (route) => {
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill(reply(bodies.length - 1));
  });
  return bodies;
};

/** Types a full authenticator code into its boxes; the last digit submits it. */
const submitTotp = async (page: Page) => {
  await expect(dialog(page).locator('.passflow-field-otp')).toHaveCount(6);
  await dialog(page).getByTestId('upgrade-dialog-code').fill('123456');
};

test("lists exactly the server's factors, in its order, with the first selected", async ({ page }) => {
  await signedInOnStepUp(page, [challenge({ acr_values: '2', available_factors: ['recovery_codes', 'totp'], totp_digits: 6 })]);
  await loadProtected(page);

  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByTestId('upgrade-dialog-alternatives').click();
  const factors = dialog(page).locator('[data-testid^="upgrade-dialog-factor-"]');
  await expect(factors).toHaveCount(2);
  await expect(factors.nth(0)).toHaveAttribute('data-testid', 'upgrade-dialog-factor-recovery_codes');
  await expect(factors.nth(1)).toHaveAttribute('data-testid', 'upgrade-dialog-factor-totp');
  await expect(factors.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog(page).getByTestId('upgrade-dialog-factor-passkey')).toHaveCount(0);
  // The recovery-code field, not the authenticator one.
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toHaveAttribute('maxlength', '24');
});

for (const [name, pasted, arrives] of [
  ['dashes arrives whole', 'ABCD-EFGH-JKMN-PQRS', 'ABCD-EFGH-JKMN-PQRS'],
  ['spaces arrives without them', 'ABCD EFGH JKMN PQRS', 'ABCDEFGHJKMNPQRS'],
] as const) {
  test(`a recovery code pasted with ${name}`, async ({ page }) => {
    await signedInOnStepUp(page, [challenge({ acr_values: '2', available_factors: ['recovery_codes'] })]);
    const bodies = await commitReplies(page, () => ({ status: 401, json: { error: { id: 'x', message: 'x', status: 401 } } }));
    await loadProtected(page);
    const code = dialog(page).getByTestId('upgrade-dialog-code');
    await code.focus();
    await page.evaluate((text) => document.execCommand('insertText', false, text), pasted);
    await dialog(page).getByRole('button', { name: 'Verify', exact: true }).click();
    await expect.poll(() => JSON.stringify(bodies)).toContain(`"${arrives}"`);
  });
}

test('sign-in required closes the dialog and goes to the app sign-in route, with no retry', async ({ page }) => {
  const api = await signedInOnStepUp(page, [signInAgain]);
  await loadProtected(page);

  await expect(page).toHaveURL((url) => url.pathname === '/step-up/auth/signin');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Load protected' })).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => protectedSettled(page)).toBe('sign-in-required');
  expect(api.calls()).toBe(1);
});

test('sign-in required on an app with no sign-in route of its own goes to the hosted login', async ({ page }) => {
  await signedInOnStepUp(page, [signInAgain], { flow: false });
  await loadProtected(page);

  await expect(page).toHaveURL((url) => url.pathname === '/oidc/authorize' && url.searchParams.get('client_id') === appId);
  expect(new URL(page.url()).searchParams.get('max_age')).toBe('0');
});

test('sign-in required in a cookie app with no sign-in route of its own says that the app is not set up', async ({ page }) => {
  const api = await signedInOnStepUp(page, [signInAgain], { flow: false, cookies: true });
  await loadProtected(page);

  await expect(dialog(page).getByText('Verification is unavailable', { exact: true })).toBeVisible();
  await expect(
    dialog(page).getByText('This service is not set up correctly. Contact its administrator.', { exact: true }),
  ).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: /try again/i })).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page).toHaveURL((url) => url.pathname === '/step-up');
  expect(api.calls()).toBe(1);
});

const levelTwo = challenge({ acr_values: '2', max_age: 600, available_factors: ['totp'], totp_digits: 6 });

for (const flow of [true, false]) {
  test(`with no refresh token the login asks for the second factor, own sign-in route: ${flow}`, async ({ page }) => {
    await signedInOnStepUp(page, [levelTwo], { flow, refresh: false });
    await loadProtected(page);

    await expect(page).toHaveURL((url) => url.pathname === '/oidc/authorize' && url.searchParams.get('client_id') === appId);
    const start = new URL(page.url()).searchParams;
    expect(start.get('acr_values')).toBe('2');
    expect(start.get('max_age')).toBe('0');
  });
}

/** Passflow's own answer to adding a passkey with an old login: it names no level. */
const recentLogin = challenge({ max_age: 600, available_factors: ['passkey'], sign_in_required: false });

for (const own of [true, false]) {
  test(`after a login that was not enough the dialog says what helps, ${own ? 'onSignInRequired' : 'own sign-in route'}`, async ({
    page,
  }) => {
    const now = Math.floor(Date.now() / 1000);
    await signedInOnStepUp(page, [recentLogin], { own, refresh: false, claims: { acr: '1', iat: now - 3600 } });
    await loadProtected(page);
    await expect(page).toHaveURL((url) => url.pathname === '/step-up/auth/signin');

    // The person logged in with the password only and is back on the page.
    await page.addInitScript(
      (access) => localStorage.setItem('access', access),
      jwt({ type: 'access', aud: [appId], scopes: ['openid'], acr: '1', iat: now }),
    );
    await page.goto(`${appOrigin}/step-up${own ? '?own' : ''}`);
    await expect(page.getByRole('button', { name: 'Load protected' })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);

    await loadProtected(page);
    await expect(
      dialog(page).getByText('Your last login is not enough for this. Log in with your passkey.', { exact: true }),
    ).toBeVisible();
    await expect(dialog(page).getByTestId('upgrade-dialog-bars')).toHaveCount(0);
    await expect(page).toHaveURL((url) => url.pathname === '/step-up');

    await dialog(page).getByRole('button', { name: 'Sign in again', exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/step-up/auth/signin');
  });
}

test('with no refresh token in an app that is not set up for the hosted sign-in, the dialog says so', async ({ page }) => {
  await signedInOnStepUp(page, [levelTwo], { refresh: false });
  await page.route('**/app/settings', (route) =>
    route.fulfill({ json: { ...appSettings, active: true, pkce_enabled: false, public_client: false } }),
  );
  await page.reload();
  await loadProtected(page);

  await expect(dialog(page).getByText('Verification is unavailable', { exact: true })).toBeVisible();
  await expect(
    dialog(page).getByText('This service is not set up correctly. Contact its administrator.', { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === '/step-up');
});

test('an older server that sends an empty list is sign-in required too', async ({ page }) => {
  await signedInOnStepUp(page, [challenge({ acr_values: '2', available_factors: [] })]);
  await loadProtected(page);

  await expect(page).toHaveURL((url) => url.pathname === '/step-up/auth/signin');
  await expect(dialog(page)).toHaveCount(0);
});

test('unsatisfiable shows why with a Close action, and goes nowhere', async ({ page }) => {
  const api = await signedInOnStepUp(page, [challenge({ acr_values: '3', available_factors: [], sign_in_required: false })]);
  await loadProtected(page);

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByText("Extra security isn't set up", { exact: true })).toBeVisible();
  await expect(dialog(page).getByText(unsatisfiableCopy, { exact: true })).toBeVisible();
  await expect(dialog(page).locator('[data-testid^="upgrade-dialog-factor-"]')).toHaveCount(0);
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page).toHaveURL((url) => url.pathname === '/step-up');
  expect(api.calls()).toBe(1);
});

const whiteCard = { text_color: '#1e1e1e', background_color: '#ffffff', card_color: '#ffffff' };
const darkCard = { text_color: '#f2f5f7', background_color: '#101820', card_color: '#1b2733' };
for (const { name, scheme, dark, card, red, icon } of [
  {
    name: 'light login theme',
    scheme: 'light',
    dark: darkCard,
    card: 'rgb(255, 255, 255)',
    red: 'rgb(180, 35, 24)',
    icon: [196, 38, 26],
  },
  {
    name: 'dark login theme',
    scheme: 'dark',
    dark: darkCard,
    card: 'rgb(27, 39, 51)',
    red: 'rgb(249, 112, 102)',
    icon: [249, 112, 102],
  },
  {
    name: 'dark login theme with a white card',
    scheme: 'dark',
    dark: whiteCard,
    card: 'rgb(255, 255, 255)',
    red: 'rgb(180, 35, 24)',
    icon: [196, 38, 26],
  },
]) {
  test(`the red message reads on a ${name}`, async ({ page }) => {
    await signedInOnStepUp(page, [challenge({ acr_values: '3', available_factors: [], sign_in_required: false })], {
      theme: { color_scheme: scheme, light_style: whiteCard, dark_style: dark },
    });
    await loadProtected(page);

    const message = dialog(page).getByText("Extra security isn't set up", { exact: true });
    await expect(message).toBeVisible();
    const shown = await drawn(message);
    expect(shown.card).toBe(card);
    expect(shown.label).toBe(red);
    expect(contrast(shown.label, shown.card)).toBeGreaterThanOrEqual(4.5);
    // The browser rounds each step of a filter.
    const drawnIcon = await strongestRed(page, dialog(page).locator('.icon-warning'));
    for (const [at, channel] of icon.entries()) expect(Math.abs((drawnIcon[at] ?? 0) - channel)).toBeLessThanOrEqual(2);
  });
}

test('after a reload the dialog reads the login theme when it opens, and only the dialog wears it', async ({ page }) => {
  const reads: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/app/settings')) reads.push(request.url());
  });
  await signedInOnStepUp(page, [challenge({ acr_values: '3', available_factors: [], sign_in_required: false })], {
    plain: true,
    theme: { color_scheme: 'dark', light_style: whiteCard, dark_style: { ...darkCard, primary_color: '#7fd1ff' } },
  });
  await waitForRequestsSoFar(page);
  // Core may read them for itself as the page loads; the dialog adds one read, when it opens.
  const onLoad = reads.length;

  await loadProtected(page);
  const message = dialog(page).getByText("Extra security isn't set up", { exact: true });
  await expect(message).toHaveCSS('color', 'rgb(249, 112, 102)');
  expect((await drawn(message)).card).toBe('rgb(27, 39, 51)');
  await expect(dialog(page)).toHaveCSS('--passflow-link-color', '#7fd1ff');
  expect(await page.evaluate(() => document.documentElement.getAttribute('style') ?? '')).not.toContain('--passflow');

  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await loadProtected(page);
  await expect(message).toHaveCSS('color', 'rgb(249, 112, 102)');
  expect(reads).toHaveLength(onLoad + 1);
});

test('a login theme that cannot be read leaves the dialog its default look', async ({ page }) => {
  await signedInOnStepUp(page, [challenge({ acr_values: '3', available_factors: [], sign_in_required: false })], {
    plain: true,
  });
  await page.route('**/app/settings', (route) => route.fulfill({ status: 500, json: {} }));
  const read = page.waitForResponse('**/app/settings');
  await loadProtected(page);
  await read;
  const message = dialog(page).getByText("Extra security isn't set up", { exact: true });
  await expect(message).toBeVisible();
  expect(await drawn(message)).toMatchObject({ card: 'rgb(255, 255, 255)', label: 'rgb(180, 35, 24)' });
});

test('a rate-limited answer says how long to wait, and asks for no new code', async ({ page }) => {
  await signedInOnStepUp(page, [challenge({ acr_values: '2', available_factors: ['totp'], totp_digits: 6 })]);
  const commits = await commitReplies(page, () => ({
    status: 429,
    headers: { 'retry-after': '30' },
    json: { error: { id: 'error.rate.limited', message: 'Slow down.' } },
  }));
  await loadProtected(page);
  await submitTotp(page);

  await expect(dialog(page).getByText('Too many attempts. Try again in 30 seconds.', { exact: true })).toBeVisible();
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toHaveCount(0);
  await waitForRequestsSoFar(page);
  expect(commits).toHaveLength(1);
});

test("a rate-limited answer with no wait shows the server's text", async ({ page }) => {
  await signedInOnStepUp(page, [challenge({ acr_values: '2', available_factors: ['totp'], totp_digits: 6 })]);
  await commitReplies(page, () => ({ status: 429, json: { error: { id: 'error.rate.limited', message: 'Slow down.' } } }));
  await loadProtected(page);
  await submitTotp(page);

  await expect(dialog(page).getByText('Slow down.', { exact: true })).toBeVisible();
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toHaveCount(0);
});

test('insufficient offers Sign in again, which goes to the app sign-in route', async ({ page }) => {
  await signedInOnStepUp(page, [
    challenge({ acr_values: '2', available_factors: ['totp'], totp_digits: 6 }),
    challenge({ acr_values: '3', available_factors: ['totp'], totp_digits: 6 }),
  ]);
  await commitReplies(page, () => ({
    status: 200,
    json: {
      access_token: jwt({ type: 'access', aud: [appId], acr: '2' }),
      refresh_token: jwt({ type: 'refresh', aud: [appId] }),
    },
  }));
  await loadProtected(page);
  await submitTotp(page);

  const signInAgain = dialog(page).getByRole('button', { name: 'Sign in again', exact: true });
  await expect(signInAgain).toBeVisible();
  await signInAgain.click();
  await expect(page).toHaveURL((url) => url.pathname === '/step-up/auth/signin');
  await expect(dialog(page)).toHaveCount(0);
});

test('a requirement that no factor can meet any more closes the open chooser and says why', async ({ page }) => {
  const api = await signedInOnStepUp(page, [
    challenge({ acr_values: '2', available_factors: ['totp'], totp_digits: 6 }),
    challenge({ acr_values: '3', available_factors: [], sign_in_required: false }),
  ]);
  await loadProtected(page);
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toBeVisible();

  // A second protected call joins the open step-up and raises it to a level this account cannot reach.
  void page.evaluate(() => fetch('/api/protected').catch(() => undefined));

  await expect(dialog(page).getByText(unsatisfiableCopy, { exact: true })).toBeVisible();
  await expect(dialog(page).getByTestId('upgrade-dialog-code')).toHaveCount(0);
  await expect(page).toHaveURL((url) => url.pathname === '/step-up');
  expect(api.calls()).toBe(2);
});
