import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { contrast, drawn } from './colour.helpers';
import { codeInput, codeStep, endpointFor } from './email-verification.helpers';
import { factorPaths } from './enrollment-contract.helpers';
import { complete, stubFedCM, start, waitForNativeReady } from './google-native.helpers';
import {
  address, app, checkPath, expectDestination, expectNoDeparture, expectPrompt, expectRefusedAddress, expectSignedIn, factor,
  failure, foreign, hold, type HostedServer, invite, joined, joinPath, mockHosted, mount, own, submit, verifyFactor, watchFor,
} from './hosted-page.helpers';
import { test } from './hosted-page-account.helpers';
import { leaveRefusedInvitation } from './refused-invitation.helpers';
import appSettings from './responses/app-settings-default.json';
import nativeSettings from './responses/app-settings-google-native.json';
import { mockHostedParent, parent } from './two-factor-parent.helpers';

test.use({ storageApp: app });

const accept = (page: Page) => page.getByRole('button', { name: /^(Join|Accept invitation)$/i });
const switchAccount = (page: Page) => page.getByRole('button', { name: /^(Use another account|Switch account)$/i });

// The server checks the invitation's own address; the browser opens it with the tenant.
async function expectChecked(page: Page, server: HostedServer, tenant: string) {
  await expectDestination(page, joined(tenant));
  expect(server.requests(checkPath).map((request) => request.postDataJSON())).toMatchObject([{ redirect_url: foreign }]);
  expect(server.visits().filter((url) => url.startsWith('https://return.example.test/'))).toHaveLength(1);
}

async function openInvitation(page: Page, token: string) {
  await page.goto(address('/signin', { invite_token: token }));
  await expect(page).toHaveURL((url) =>
    url.pathname === mount + '/invitation' && url.searchParams.get('invite_token') === token,
  );
  await expect(page.getByTestId('invitation-join')).toBeVisible();
  await expect(accept(page)).toBeEnabled();
}

const themes = {
  light: { primary_color: '#8a1c4a', text_color: '#3b1f00', background_color: '#fff4e6', card_color: '#ffffff' },
  dark: { primary_color: '#2b5fc4', text_color: '#f2f5f7', background_color: '#101820', card_color: '#1b2733' },
};
for (const [scheme, system, primary, fill] of [
  ['dark', 'light', 'rgb(43, 95, 196)', 'rgba(0, 0, 0, 0)'],
  ['light', 'dark', 'rgb(138, 28, 74)', 'rgb(255, 255, 255)'],
] as const) {
  test(`Switch account follows the app's ${scheme} theme on a ${system} system, and the page keeps its scheme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: system });
    await mockHosted(page, { account: 'reader' });
    await page.route('**/app/settings', (route) => route.fulfill({ json: {
      ...appSettings, id: app, active: true,
      login_app_theme: { application_name: 'Acme', color_scheme: scheme, light_style: themes.light, dark_style: themes.dark },
    } }));
    const release = await hold(page, '/app/settings');
    await page.goto(address('/invitation', { invite_token: invite() }));
    const pageScheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    const before = await pageScheme();

    release();
    // The app's theme has arrived.
    await expect(accept(page)).toHaveCSS('background-color', primary);
    await expect(switchAccount(page)).toHaveClass(/passflow-button--outlined/);
    await expect(switchAccount(page)).toHaveCSS('background-color', fill);
    await expect.poll(async () => {
      const { label, surface } = await drawn(switchAccount(page));
      return contrast(label, surface);
    }).toBeGreaterThanOrEqual(4.5);
    expect(await pageScheme()).toBe(before);
  });
}

// REQ-order, REQ-no-join
test('a signed-out invite finishes by password without flashing the join screen', async ({ page }) => {
  const server = await mockHosted(page);
  const neverJoined = await watchFor(page, '[data-testid="invitation-join"]');
  const token = invite();
  await page.goto(address('/signin', { invite_token: token }));
  const login = page.waitForRequest('**/auth/login');
  await submit(page);
  expect((await login).postDataJSON()).toMatchObject({ invite_token: token });
  await expectSignedIn(page);
  await neverJoined();
  expect(server.requests(joinPath)).toHaveLength(0);
  await expectNoDeparture(page, server);
});

test('an invitation refused in the second factor ends the sign-in, and the next one goes without it', async ({ page }) => {
  const server = await mockHosted(page);
  await page.route('**/auth/login', (route) => route.fulfill({ json: factor }));
  await page.route('**' + factorPaths.totp, (route) => failure(route, 400, 'error.api.invite.archived', 'Private translated server diagnostic'));
  await page.goto(address('/signin', { invite_token: invite() }));
  await submit(page);
  await verifyFactor(page);

  await leaveRefusedInvitation(page);
  await expectPrompt(page);
  await page.route('**/auth/login', (route) => server.complete(route));
  const login = page.waitForRequest('**/auth/login');
  await submit(page);
  expect((await login).postDataJSON()).not.toHaveProperty('invite_token');
  await expectSignedIn(page);
});

test('an invitation refused in the second factor under a parent request keeps the parent request', async ({ page }) => {
  await mockHosted(page);
  await mockHostedParent(page);
  await page.route('**/auth/login', (route) => route.fulfill({ json: factor }));
  await page.route('**' + factorPaths.totp, (route) => failure(route, 400, 'error.api.invite.archived', 'Private translated server diagnostic'));
  await page.goto(address('/signin', { parent_challenge_id: parent, invite_token: invite() }));
  await submit(page);
  await verifyFactor(page);

  await leaveRefusedInvitation(page);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ appid: app, parent_challenge_id: parent });
});

// REQ-issued
for (const method of ['signup', 'signin', 'email code', 'second factor', 'account picker'] as const) {
  test(`${method} opens only the checked invitation address, with the joined tenant`, async ({ page }) => {
    const server = await mockHosted(page);
    const flow = method === 'signup' ? 'signup' : 'signin';
    const token = invite(foreign, 'team');
    const picker = method === 'account picker';
    if (method === 'second factor') {
      await page.route('**/auth/login', (route) => route.fulfill({ json: factor }));
    }
    if (method === 'email code') {
      await page.route('**/auth/login', (route) => route.fulfill({ json: codeStep() }));
    }
    if (picker) {
      await stubFedCM(page, 'token');
      await page.route('**/app/settings', (route) => route.fulfill({ json: { ...nativeSettings, id: app, active: true } }));
      await page.route('**' + start, (route) =>
        route.fulfill({ json: { challenge_id: 'native-1', nonce: 'nonce-1', expires_in: 600 } }),
      );
      await page.route('**' + complete, (route) => server.complete(route, { sign_in_method: 'google' }));
    }

    const path = picker ? complete : endpointFor(flow);
    const release = await hold(page, path);
    await page.goto(address('/' + flow, { invite_token: token, redirectto: own }));
    const sent = page.waitForRequest('**' + path);
    if (picker) {
      await waitForNativeReady(page);
      await page.getByRole('button', { name: /google/i }).click();
    } else {
      await submit(page, flow);
    }
    const body = (await sent).postDataJSON();
    if (picker) {
      expect(server.requests(start).map((request) => request.postDataJSON())).toMatchObject([{ invite_token: token }]);
      expect(body).toEqual({ challenge_id: 'native-1', id_token: expect.stringMatching(/\S/) });
    } else {
      expect(body).toMatchObject({ invite_token: token });
    }
    await expectNoDeparture(page, server);
    release();
    if (method === 'second factor') {
      await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeVisible();
      await expectNoDeparture(page, server);
      await verifyFactor(page);
    }
    if (method === 'email code') {
      await expect(codeInput(page)).toBeVisible();
      await expectNoDeparture(page, server);
      await codeInput(page).fill('123456');
    }
    await expectChecked(page, server, 'team');
  });
}

for (const start of ['signin', 'signup'] as const) {
  test(`Back after an invited sign-up that started at /${start} does not open the used invitation`, async ({ page }) => {
    const server = await mockHosted(page);
    await page.goto(address('/' + start, { invite_token: invite(foreign, 'team') }));
    if (start === 'signin') await page.getByRole('link', { name: 'Sign Up', exact: true }).click();
    await submit(page, 'signup');
    await expectChecked(page, server, 'team');

    const seen: string[] = [];
    while (page.url() !== 'about:blank' && seen.length < 5) {
      await page.goBack();
      seen.push(page.url());
    }
    expect(seen.at(-1)).toBe('about:blank');
    expect(seen.filter((url) => url.includes('invite_token'))).toEqual([]);
  });
}

test('an invited sign-up ends also when the browser does not go back over the invitation', async ({ page }) => {
  await page.addInitScript(() => {
    window.history.go = () => undefined;
  });
  const server = await mockHosted(page);
  await page.goto(address('/signin', { invite_token: invite(foreign, 'team') }));
  await page.getByRole('link', { name: 'Sign Up', exact: true }).click();
  await submit(page, 'signup');
  await expectChecked(page, server, 'team');
});

// REQ-issued
for (const [name, tenant] of [['names the joined workspace', 'team'], ['without a known tenant keeps its text', undefined]] as const) {
  test(`a refused invitation address shows the refusal instead of leaving: ${name}`, async ({ page }) => {
    const server = await mockHosted(page);
    await page.route('**' + checkPath, (route) =>
      failure(route, 400, 'error.app.redirect.url.not.registered', 'Not registered'),
    );
    await page.goto(address('/signin', { invite_token: invite(foreign, tenant) }));
    await submit(page);
    await expectRefusedAddress(page, tenant !== undefined);
    expect(server.requests(checkPath).map((r) => r.postDataJSON())).toMatchObject([{ redirect_url: foreign }]);
    expect(server.visits().filter((url) => url.startsWith('https://return.example.test/'))).toEqual([]);
  });
}

// REQ-untrusted
test('a forged invitation cannot redirect after a refused sign-in', async ({ page }) => {
  const server = await mockHosted(page);
  const token = invite(foreign);
  const url = address('/signin', { invite_token: token });
  await page.route('**/auth/login', (route) =>
    failure(route, 400, 'error.invite.email.domain_not_allowed', 'This invitation is not valid for that address.'),
  );
  await page.goto(url);
  const login = page.waitForRequest('**/auth/login');
  await submit(page);
  expect((await login).postDataJSON()).toMatchObject({ invite_token: token });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(url);
  await expectNoDeparture(page, server);
});

// REQ-order, REQ-issued, REQ-invitation
test('a live invitation beats immediate completion and waits for join acceptance', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  const release = await hold(page, joinPath);
  const token = invite(foreign);
  await openInvitation(page, token);
  await expect(page.getByRole('heading', { name: /My Workspace/ })).toBeVisible();
  await expect(switchAccount(page)).toBeEnabled();
  await expect(page.getByText(/signed in as|previous-person/i)).toHaveCount(0);
  const invitation = page.getByTestId('invitation-join');
  const blankLines = await invitation.evaluate((root) =>
    Array.from(root.querySelectorAll('p, [role="paragraph"], br')).filter((line) =>
      line.getClientRects().length > 0 && !line.textContent?.trim(),
    ).length,
  );
  expect(blankLines).toBe(0);
  const current = page.url();
  await expectNoDeparture(page, server);
  const sent = page.waitForRequest('**' + joinPath);
  await accept(page).click();
  const request = await sent;
  expect(request.method()).toBe('POST');
  expect(request.postDataJSON()).toMatchObject({ invite_token: token });
  await expect(page).toHaveURL(current);
  await expectNoDeparture(page, server);
  release();
  await expectChecked(page, server, 'workspace');
});

// REQ-untrusted, REQ-invitation
for (const [status, id, message] of [
  [400, 'error.invite.unlisted', 'Cette invitation est invalide.'],
  [403, 'error.invite.email.domain_not_allowed', 'Votre adresse ne peut pas rejoindre ce domaine.'],
] as const) {
  test(`a refused join stays on the invitation and shows the ${status} message`, async ({ page }) => {
    const server = await mockHosted(page, { account: 'previous-person' });
    await page.route('**' + joinPath, (route) => failure(route, status, id, message));
    await openInvitation(page, invite(foreign));
    const current = page.url();
    await expectNoDeparture(page, server);
    await accept(page).click();
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page).toHaveURL(current);
    await expect(accept(page)).toBeEnabled();
    await expectNoDeparture(page, server);
  });
}

// REQ-invitation
test('a sign-in after switching accounts goes to the invitation address with the joined tenant', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  await openInvitation(page, invite(foreign, 'team'));
  await switchAccount(page).click();
  await expectPrompt(page);
  await submit(page);
  await expectChecked(page, server, 'team');
});

// REQ-invitation
test('switching accounts keeps the invitation and forces the form', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  const token = invite(foreign);
  await openInvitation(page, token);
  await switchAccount(page).click();
  await expectPrompt(page);
  expect(new URL(page.url()).searchParams.get('invite_token')).toBe(token);
  await expectNoDeparture(page, server);
  expect(server.requests(joinPath)).toHaveLength(0);
});

// REQ-invitation
test('joining without a destination shows the joined screen', async ({ page }) => {
  const server = await mockHosted(page, { account: 'previous-person' });
  await openInvitation(page, invite());
  const joined = page.waitForResponse('**' + joinPath);
  await accept(page).click();
  expect((await joined).ok()).toBe(true);
  await expect(page.getByRole('heading', { name: "You're signed in", exact: true })).toBeVisible();
  await expect(page.getByText('You can close this page.', { exact: true })).toBeVisible();
  await expect(accept(page)).toHaveCount(0);
  await expectNoDeparture(page, server);
});
