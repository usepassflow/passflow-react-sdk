import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForRequestsSoFar } from './network.helpers';
import { publicKeyOptions, stubPasskey } from './two-factor-passkey.helpers';

const user_code = 'WDJB-MJHT';
const email = 'ada@example.com';
const scopes = ['email', 'openid', 'offline_access'];
const preview = [{ kind: 'scope', scope: 'email', entry: 'claim:email_verified', name: 'email_verified' }];
const custom = { kind: 'custom', name: 'plan', entry: 'claim:plan', description: 'Your subscription plan' };
const answer = {
  approval_ticket: 'first',
  email,
  device_mode: 'consent',
  required_scopes: ['openid'],
  claims: preview,
};
const stopLine = 'Not approved yet. Review the access below.';
const approval = (granted_scopes: string[], approval_ticket = 'first') => ({ user_code, approval_ticket, granted_scopes });

type Scenario = {
  mode?: 'consent' | 'full_login' | 'passkey';
  requested?: string[];
  required?: string[];
  claims?: Record<string, unknown>[];
  answers?: Record<string, unknown>[];
  secondFactor?: Record<string, unknown>;
  rejectFirst?: boolean;
};

const openDevice = async (page: Page, scenario: Scenario = {}) => {
  const { mode = 'consent', requested = scopes, required = ['openid'], claims = preview, answers = [answer] } = scenario;
  const labels: Record<string, string> = { email: 'Email access', openid: 'Sign in', offline_access: 'Offline access' };
  const authentications: unknown[] = [];
  const factors: unknown[] = [];
  const approvals: unknown[] = [];

  await page.route('**/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/passflow-settings.json') }),
  );
  await page.route('**/app/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/app-settings.json') }),
  );
  if (mode === 'passkey') {
    await stubPasskey(page);
    await page.route('**/oidc/device/passkey/start', (route) =>
      route.fulfill({ json: { challenge_id: 'challenge-1', publicKey: { ...publicKeyOptions, allowCredentials: [] } } }),
    );
  }
  await page.route('**/oidc/device/info?**', (route) =>
    route.fulfill({
      json: {
        mode,
        user_code: mode === 'passkey' ? undefined : user_code,
        app_name: 'Notes',
        methods: { password: mode !== 'passkey', passkey: mode === 'passkey' },
        csrf_token: 'csrf-device',
        bot_mode: 'bot_friendly',
        resources: [],
        scopes: requested,
        scope_metadata: requested.map((scope) => ({
          scope,
          label: labels[scope] ?? scope,
          description: '',
          required: required.includes(scope),
        })),
        claims,
      },
    }),
  );
  await page.route('**/oidc/device/authenticate', (route) => {
    authentications.push(route.request().postDataJSON());
    const json = answers[authentications.length - 1];
    return json ? route.fulfill({ json }) : route.fulfill({ status: 400, json: { error: 'unexpected sign-in' } });
  });
  await page.route('**/oidc/device/second-factor', (route) => {
    factors.push(route.request().postDataJSON());
    return route.fulfill({ json: scenario.secondFactor ?? {} });
  });
  await page.route('**/oidc/device/approve', (route) => {
    expect(route.request().method()).toBe('POST');
    approvals.push(route.request().postDataJSON());
    if (scenario.rejectFirst && approvals.length === 1) {
      return route.fulfill({
        status: 400,
        json: { error: 'invalid_request', error_description: 'failed to approve this request' },
      });
    }
    return route.fulfill({ json: { approved: true } });
  });

  await page.goto(`http://localhost:5173/device?user_code=${user_code}`);
  const address = page.getByLabel('Email', { exact: true });
  const password = page.getByLabel('Password', { exact: true });
  const submit = page.getByRole('button', { name: mode === 'full_login' ? 'Sign In' : 'Approve', exact: true });
  const approve = page.getByRole('button', { name: /^Approve(?: this device)?$/ });
  const choice = (name: string) => page.getByRole('switch', { name, exact: true });
  const toggle = (name: string) => page.getByText(name, { exact: true }).click();
  const fill = async (account = email) => {
    await address.fill(account);
    await password.fill('example-password');
  };
  const confirm = async (account = email) => {
    await fill(account);
    await submit.click();
  };
  const review = async () => {
    await expect(page.locator(':focus')).toHaveText(stopLine);
    await expect(approve).toBeEnabled();
    await expect(approve).not.toBeFocused();
    await waitForRequestsSoFar(page);
    expect(approvals).toEqual([]);
  };
  const done = async (expected: unknown[]) => {
    await expect.poll(() => approvals).toEqual(expected);
    await waitForRequestsSoFar(page);
    expect(approvals).toEqual(expected);
  };
  return { authentications, factors, approvals, address, submit, approve, choice, toggle, fill, confirm, review, done };
};

test('an unchanged preview approves once with only the selected scopes', async ({ page }) => {
  const flow = await openDevice(page);
  await expect(page.getByText('email_verified', { exact: true })).toBeVisible();
  await flow.toggle('Offline access');
  await flow.confirm();
  await flow.done([approval(['email', 'openid'])]);
  expect(flow.authentications).toMatchObject([{ method: 'password', email, user_code }]);
});

// REQ-device-review
for (const disclosure of ['missing claims', 'unseen claims'] as const) {
  test(`passkey mode stops for review with ${disclosure} and grants only the approved scopes`, async ({ page }) => {
    const signedIn = { approval_ticket: 'passkey-ticket', email, device_mode: 'passkey', required_scopes: ['openid'] };
    const flow = await openDevice(page, {
      mode: 'passkey',
      claims: [],
      answers: [disclosure === 'missing claims' ? signedIn : { ...signedIn, claims: [...preview, custom] }],
    });

    await flow.review();
    expect(flow.authentications).toMatchObject([{ method: 'passkey', user_code }]);
    const required = page.getByTestId('access-scope-openid');
    await expect(required.getByText('Sign in', { exact: true })).toBeVisible();
    await expect(required.getByRole('switch')).toHaveCount(0);
    await expect(flow.choice('Email access')).toBeChecked();
    await expect(flow.choice('Offline access')).toBeChecked();
    if (disclosure === 'unseen claims') {
      await expect(page.getByTestId('access-scope-email').getByRole('listitem')).toHaveText('email_verified');
      await expect(page.getByRole('list', { name: 'This service will receive' })).toHaveText('Your subscription plan');
    }

    await flow.toggle('Offline access');
    await expect(flow.choice('Offline access')).not.toBeChecked();
    await waitForRequestsSoFar(page);
    expect(flow.approvals).toEqual([]);
    await flow.approve.click();
    await flow.done([approval(['email', 'openid'], signedIn.approval_ticket)]);
  });
}

test('an unseen custom claim opens review before approval', async ({ page }) => {
  const flow = await openDevice(page, { answers: [{ ...answer, claims: [custom] }] });
  await expect(page.getByText('email_verified', { exact: true })).toBeVisible();
  await expect(page.getByText('Your subscription plan')).toHaveCount(0);
  await flow.confirm();
  await flow.review();
  await expect(page.getByText('email_verified', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'This service will receive' })).toHaveText('Your subscription plan');
  await flow.toggle('Email access');
  await flow.approve.click();
  await flow.done([approval(['openid', 'offline_access'])]);
});

for (const [scope, label] of [
  ['email', 'Email access'],
  ['offline_access', 'Offline access'],
] as const) {
  test(`forcing ${scope} back on opens review with a required row`, async ({ page }) => {
    const flow = await openDevice(page, {
      answers: [{ ...answer, required_scopes: ['openid', scope] }],
    });
    const row = page.getByTestId(`access-scope-${scope}`);
    await flow.toggle(label);
    await expect(flow.choice(label)).not.toBeChecked();
    await expect(row.getByRole('listitem')).toHaveCount(0);
    await flow.confirm();
    await flow.review();
    await expect(row.getByText(label, { exact: true })).toBeVisible();
    await expect(row.getByRole('switch')).toHaveCount(0);
    if (scope === 'email') await expect(row.getByRole('listitem')).toHaveText('email_verified');
    else await expect(row.getByRole('listitem')).toHaveCount(0);
    await flow.approve.click();
    await flow.done([approval(scopes)]);
  });
}

test('a new claim after the second factor waits for approval using the final proof', async ({ page }) => {
  const flow = await openDevice(page, {
    answers: [
      {
        approval_ticket: 'first',
        email,
        device_mode: 'consent',
        second_factor_required: true,
        second_factor_methods: ['totp'],
        totp_digits: 6,
      },
    ],
    secondFactor: { approval_ticket: 'both', claims: [custom], required_scopes: ['openid'] },
  });
  await flow.confirm();
  const code = page.getByLabel('Authenticator code');
  await expect(code).toBeVisible();
  await waitForRequestsSoFar(page);
  expect(flow.approvals).toEqual([]);
  await expect(page.getByText('Your subscription plan')).toHaveCount(0);
  await code.fill('123456');
  await flow.review();
  expect(flow.factors).toEqual([{ user_code, approval_ticket: 'first', method: 'totp', code: '123456' }]);
  await expect(page.getByText('Your subscription plan')).toBeVisible();
  await flow.approve.click();
  await flow.done([approval(scopes, 'both')]);
});

test('after approval fails a different email earns its own approval', async ({ page }) => {
  const next = 'bea@example.com';
  const flow = await openDevice(page, {
    answers: [answer, { ...answer, email: next, approval_ticket: 'next' }],
    rejectFirst: true,
  });
  await flow.confirm();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(flow.address).toBeEditable();
  await expect(page.getByText(stopLine)).toHaveCount(0);
  expect(flow.approvals).toEqual([approval(scopes)]);
  await flow.confirm(next);
  await flow.done([approval(scopes), approval(scopes, 'next')]);
  expect(flow.authentications).toMatchObject([{ email }, { email: next }]);
});

test('a failed explicit approval keeps the review and its disclosure', async ({ page }) => {
  const flow = await openDevice(page, { answers: [{ ...answer, claims: [custom] }], rejectFirst: true });
  await flow.confirm();
  await flow.review();
  await flow.approve.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByText(stopLine)).toBeVisible();
  await expect(page.getByText('Your subscription plan')).toBeVisible();
  await expect(flow.approve).toBeEnabled();
  await expect(flow.address).toHaveCount(0);
  expect(flow.approvals).toEqual([approval(scopes)]);
});

test('an empty selection permits full login but not approval', async ({ page }) => {
  const flow = await openDevice(page, {
    mode: 'full_login',
    requested: ['email', 'offline_access'],
    required: [],
    claims: [],
    answers: [{ ...answer, device_mode: 'full_login', required_scopes: [], claims: [] }],
  });
  await flow.toggle('Email access');
  await flow.toggle('Offline access');
  await flow.fill();
  await expect(flow.submit).toBeEnabled();
  await flow.submit.click();
  await expect(page.locator(':focus')).toHaveText(/Signed in as\s*ada@example\.com/i);
  await expect(flow.approve).toBeDisabled();
  await expect(flow.approve).toHaveAccessibleDescription('Turn on at least one permission to continue.');
  await waitForRequestsSoFar(page);
  expect(flow.approvals).toEqual([]);
  await flow.toggle('Offline access');
  await expect(flow.approve).toBeEnabled();
  await flow.approve.click();
  await flow.done([approval(['offline_access'])]);
});

test('device tenant wording updates independently of the scoped copy', async ({ page }) => {
  const tenants = { kind: 'access_list', entry: 'claim:tenants', name: 'tenants' };
  const claims = [tenants, { ...tenants, kind: 'scope', scope: 'tenant:z' }];
  const flow = await openDevice(page, {
    requested: ['tenant:z', 'openid', 'tenant:a'],
    claims,
    answers: [{ ...answer, claims }],
  });
  const line = page.getByRole('list', { name: 'This service will receive' }).getByRole('listitem');
  const scoped = page.getByTestId('access-scope-tenant:z').getByRole('listitem');
  await expect(line).toHaveText('Only these tenants: z, a');
  await expect(scoped).toHaveText('tenants');
  await flow.toggle('tenant:z');
  await expect(scoped).toHaveCount(0);
  await expect(line).toHaveText('Only these tenants: a');
  await flow.toggle('tenant:a');
  await expect(line).toHaveText('All your tenants');
  await flow.toggle('tenant:z');
  await expect(line).toHaveText('Only these tenants: z');
  await expect(scoped).toHaveText('tenants');
  await flow.confirm();
  await flow.done([approval(['tenant:z', 'openid'])]);
});
