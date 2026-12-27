import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

const openFlow = async (page: Page, name: string, query = '') => {
  await page.goto(`http://localhost:6107/iframe.html?id=flows-consentflow--${name}&viewMode=story${query}`);
  await waitForStoryRendered(page);
};

const allow = (page: Page) => page.getByRole('button', { name: 'Allow', exact: true });
const receives = (page: Page) => page.getByRole('list', { name: 'This service will receive' }).getByRole('listitem');
const disclosures = [
  { kind: 'scope', scope: 'email', name: 'email', entry: 'claim:email' },
  { kind: 'access_list', name: 'email', entry: 'claim:email' },
  { kind: 'custom', name: 'plan', entry: 'claim:plan', description: 'Your subscription plan' },
];

for (const [name, fields] of [
  ['with disclosures', { claims: disclosures }],
  ['with an empty list', { claims: [] }],
  ['without the claims field', {}],
] as const) {
  test(`Allow sends the selected scopes in order ${name}`, async ({ page }) => {
    const callback = 'https://app.example/callback?code=ok';
    const decisions: unknown[] = [];
    await page.route('https://app.example/**', (route) => route.fulfill({ contentType: 'text/html', body: 'done' }));
    await page.route('**/oidc/requests/choices', (route) =>
      route.fulfill({
        json: {
          request_id: 'request',
          client_id: 'app',
          app_name: 'Notes',
          app_logo_url: '',
          requested_scopes: ['profile', 'email', 'notes:read', 'openid'],
          scope_metadata: [
            { scope: 'openid', label: 'Sign in', description: '', required: true },
            { scope: 'profile', label: 'Profile', description: '' },
            { scope: 'email', label: 'Email address', description: '' },
          ],
          resources: [{ uri: 'https://api.example', scopes: [{ scope: 'notes:read', label: 'Read notes' }] }],
          redirect_uri: 'https://app.example/callback',
          state: 'state',
          response_mode: 'query',
          first_party: false,
          csrf_token: 'csrf-1',
          ...fields,
        },
      }),
    );
    await page.route('**/oidc/requests/choices/consent', (route) => {
      const request = route.request();
      decisions.push({ method: request.method(), body: request.postDataJSON() });
      return route.fulfill({ json: { kind: 'redirect', url: callback } });
    });
    await openFlow(page, 'default', '&consent_challenge_id=choices');
    const email = page.getByText('Email address', { exact: true });
    const profile = page.getByText('Profile', { exact: true });
    await expect(page.getByRole('switch', { name: 'Email address' })).toBeChecked();
    const row = page.getByTestId('consent-scope-email');
    if ('claims' in fields && fields.claims.length) {
      await expect(row.getByRole('listitem')).toHaveText('email');
      await expect(receives(page)).toHaveText(['email', 'Your subscription plan']);
    } else {
      await expect(row.getByRole('list')).toHaveCount(0);
      await expect(page.getByText('This service will receive')).toHaveCount(0);
    }

    await profile.click();
    await email.click();
    await profile.click();
    await expect(row.getByRole('list')).toHaveCount(0);
    if ('claims' in fields && fields.claims.length) {
      await expect(receives(page)).toHaveText(['email', 'Your subscription plan']);
    }
    await allow(page).click();
    await expect(page).toHaveURL(callback);
    expect(decisions).toEqual([{ method: 'POST', body: { granted_scopes: ['profile', 'notes:read', 'openid'] } }]);
  });
}

test('turning off email keeps the API disclosure but omits the scope', async ({ page }) => {
  await openFlow(page, 'third-party-claims');
  await expect(page.getByText('email_verified', { exact: true })).toBeVisible();
  await page.getByText('See your email address', { exact: true }).click();
  await expect(page.getByText('email_verified', { exact: true })).toBeHidden();
  await expect(receives(page)).toHaveText(['email', 'Your subscription plan']);
  await allow(page).click();
  await expect(page.getByRole('alert')).toContainText('Allow would grant: openid, profile, notes:read, offline_access.');
});

test('turning off the last tenant grants access to all tenants', async ({ page }) => {
  await openFlow(page, 'tenant-claims');
  const acme = page.getByText('tenant:acme', { exact: true });
  const globex = page.getByText('tenant:globex', { exact: true });
  const line = receives(page);
  await expect(line).toHaveText('Only these tenants: acme, globex');
  await acme.click();
  await expect(line).toHaveText('Only these tenants: globex');
  await globex.click();
  await expect(line).toHaveText('All your tenants');
  await acme.click();
  await expect(line).toHaveText('Only these tenants: acme');
  await allow(page).click();
  await expect(page.getByRole('alert')).toContainText('Allow would grant: openid, tenant:acme.');
});

for (const story of ['mcp-verified-local-client', 'mcp-verified-web-client', 'mcp-unverified-with-warnings', 'old-server']) {
  test(`${story} shows the requested switches without disclosures`, async ({ page }) => {
    await openFlow(page, story);
    await expect(allow(page)).toBeEnabled();
    await expect(page.getByRole('switch')).toHaveCount(story === 'old-server' ? 4 : 3);
    await expect(page.getByText('This service will receive')).toHaveCount(0);
    await expect(receives(page)).toHaveCount(0);
  });
}
