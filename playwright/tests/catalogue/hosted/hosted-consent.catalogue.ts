import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { callback } from '../../two-factor-parent.helpers';

const consentId = 'consent-row';
let decisions: { csrf?: string; body: unknown }[] = [];

catalogueEntry({
  id: 'hosted-consent',
  title: 'Consent to a third-party app',
  surface: 'hosted',
  family: 'hosted',
  description:
    "After the sign-in, another company's app asks for access to the account. The user turns off what they do not want to share and chooses Allow, and the browser returns to the app.",
  docs: 'https://docs.usepassflow.com/guides/oauth/consent#what-the-user-sees',
  config: {
    app: { oidc_settings: { first_party: false }, redirect_urls: [callback] },
    url: `<server>/oidc/authorize?client_id=<app-id>&redirect_uri=${callback}&response_type=code&scope=openid%20email%20profile&state=<state>`,
    account: 'is signed in and has not allowed this app these scopes before',
  },
  // The page's own requests have no runtime spec: their shapes are the hook's (src/hooks/use-consent.ts).
  mocksFrom: ['two-factor-parent.helpers.ts'],
  mocks: async (page, config) => {
    decisions = [];
    await page.route(
      (url) => url.pathname === `/oidc/requests/${consentId}`,
      (route) =>
        route.fulfill({
          json: {
            client_id: 'ledger-sync',
            app_name: 'Ledger Sync',
            app_logo_url: '',
            requested_scopes: ['openid', 'email', 'profile'],
            scope_metadata: [
              { scope: 'openid', label: 'Confirm who you are', description: "Lets the app know it's you", required: true },
              { scope: 'email', label: 'See your email address', description: '', required: false },
              { scope: 'profile', label: 'See your name and profile picture', description: '', required: false },
            ],
            redirect_uri: callback,
            state: 'rp-state',
            response_mode: 'query',
            first_party: false,
            csrf_token: 'consent-csrf',
            client_kind: 'registered',
            redirect_host: new URL(callback).host,
            verified: false,
            resources: [],
            warnings: [],
          },
        }),
    );
    await page.route(
      (url) => url.pathname === `/oidc/requests/${consentId}/consent`,
      (route) => {
        const request = route.request();
        decisions.push({ csrf: request.headers()['x-passflow-csrf'], body: request.postDataJSON() });
        return route.fulfill({ json: { kind: 'redirect', url: `${callback}?code=rp-code&state=rp-state` } });
      },
    );
    await page.route(`${callback}**`, (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Relying party</h1>' }));
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'See what the app asks for',
      run: async (page) => {
        await page.goto(`/web/consent?consent_challenge_id=${consentId}`);
        await expect(page.getByRole('heading', { name: 'Allow Ledger Sync to access your account?' })).toBeVisible();
        await expect(page.getByRole('switch', { name: 'See your email address' })).toBeChecked();
        await expect(page.getByRole('switch', { name: 'See your name and profile picture' })).toBeChecked();
      },
    },
    {
      title: 'Turn off the name and picture',
      run: async (page) => {
        await page.getByText('See your name and profile picture', { exact: true }).click();
        await expect(page.getByRole('switch', { name: 'See your name and profile picture' })).not.toBeChecked();
        expect(decisions).toEqual([]);
      },
    },
    {
      title: 'Allow and return to the app',
      run: async (page) => {
        await page.getByRole('button', { name: 'Allow', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Relying party' })).toBeVisible();
        expect(page.url()).toBe(`${callback}?code=rp-code&state=rp-state`);
        expect(decisions).toEqual([{ csrf: 'consent-csrf', body: { granted_scopes: ['openid', 'email'] } }]);
      },
    },
  ],
});
