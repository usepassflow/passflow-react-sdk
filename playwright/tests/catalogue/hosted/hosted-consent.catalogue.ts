import { OPENID_SCOPE, scopeClaims, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { callback } from '../../two-factor-parent.helpers';

const consentId = 'consent-row';
const returned = `${callback}?code=rp-code&state=rp-state&iss=${encodeURIComponent('https://auth.example.com')}`;
/** What `profile` releases when the app has no claim list of its own (the server's src/claims/catalogue.go). */
const profileClaims = [
  'name',
  'given_name',
  'family_name',
  'middle_name',
  'nickname',
  'preferred_username',
  'profile',
  'picture',
  'website',
  'gender',
  'locale',
  'birthdate',
  'zoneinfo',
  'updated_at',
];
let decisions: { csrf?: string; body: unknown }[] = [];

catalogueEntry({
  id: 'hosted-consent',
  title: 'Consent to a third-party app',
  surface: 'hosted',
  family: 'hosted',
  description:
    "After the sign-in, another company's app asks for access to the account. The page lists the claims each permission gives the app. The user turns off what they do not want to share and chooses Allow, and the browser returns to the app.",
  docs: 'https://docs.usepassflow.com/guides/oauth/consent#what-the-user-sees',
  config: {
    app: { oidc_settings: { first_party: false }, redirect_urls: [callback] },
    url: `<server>/oidc/authorize?client_id=<app-id>&redirect_uri=${callback}&response_type=code&scope=openid%20email%20profile&state=<state>&code_challenge=<generated-challenge>&code_challenge_method=S256`,
    account: 'is signed in and has not allowed this app these scopes before',
  },
  mocksFrom: ['consent-claims-flow.spec.ts', 'two-factor-parent.helpers.ts'],
  mocks: async (page, config) => {
    decisions = [];
    await page.route(
      (url) => url.pathname === `/oidc/requests/${consentId}`,
      (route) =>
        route.fulfill({
          json: {
            request_id: consentId,
            client_id: 'ledger-sync',
            app_name: 'Ledger Sync',
            app_logo_url: '',
            requested_scopes: ['openid', 'email', 'profile'],
            scope_metadata: [
              OPENID_SCOPE,
              { scope: 'email', label: 'See your email address', description: '', required: false },
              { scope: 'profile', label: 'See your name and profile picture', description: '', required: false },
            ],
            redirect_uri: callback,
            state: 'rp-state',
            response_mode: 'query',
            issuer: 'https://auth.example.com',
            first_party: false,
            csrf_token: 'consent-csrf',
            client_kind: 'registered',
            redirect_host: new URL(callback).host,
            verified: false,
            resources: [],
            claims: [...scopeClaims('profile', profileClaims), ...scopeClaims('email', ['email', 'email_verified'])],
            warnings: [],
          },
        }),
    );
    await page.route(
      (url) => url.pathname === `/oidc/requests/${consentId}/consent`,
      (route) => {
        const request = route.request();
        decisions.push({ csrf: request.headers()['x-passflow-csrf'], body: request.postDataJSON() });
        return route.fulfill({ json: { kind: 'redirect', url: returned } });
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
        await expect(page.getByTestId('consent-scope-email').getByRole('listitem')).toHaveText(['email', 'email_verified']);
        await expect(page.getByTestId('consent-scope-profile').getByRole('listitem')).toHaveText(profileClaims);
      },
    },
    {
      title: 'Turn off the name and picture',
      run: async (page) => {
        await page.getByText('See your name and profile picture', { exact: true }).click();
        await expect(page.getByRole('switch', { name: 'See your name and profile picture' })).not.toBeChecked();
        await expect(page.getByTestId('consent-scope-profile').getByRole('listitem')).toHaveCount(0);
        await expect(page.getByTestId('consent-scope-email').getByRole('listitem')).toHaveCount(2);
        expect(decisions).toEqual([]);
      },
    },
    {
      title: 'Allow and return to the app',
      run: async (page) => {
        await page.getByRole('button', { name: 'Allow', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Relying party' })).toBeVisible();
        expect(page.url()).toBe(returned);
        expect(decisions).toEqual([{ csrf: 'consent-csrf', body: { granted_scopes: ['openid', 'email'] } }]);
      },
    },
  ],
});
