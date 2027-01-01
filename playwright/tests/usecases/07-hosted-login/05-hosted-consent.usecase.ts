import { expect } from '../../../fixture';
import { OPENID_SCOPE, scopeClaims, serveApp, standInPage } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';

const consentId = 'consent-row';
/** An address of the client, which is not the app of the other flows. */
const callback = 'https://ledger-sync.example.com/callback';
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

usecase({
  id: 'hosted-consent',
  title: 'A client asks for access',
  surface: 'hosted',
  family: 'hosted',
  description:
    'After the sign-in, a client asks for access to the account. The page lists the claims each permission gives the client. The user turns off what they do not want to share and chooses Allow, and the browser returns to the client.',
  summary:
    "After the sign-in, the consent screen shows what the client asks for, the user turns off what they don't want to share, and chooses Allow.",
  docsSection: 'OAuth and OIDC',
  docs: 'https://docs.usepassflow.com/guides/oauth/consent#what-the-user-sees',
  config: {
    // The person logs in with the default login app, a Passflow app. The OAuth app only asks.
    server: { login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>' } } },
    resources: { oauth_app: { oidc_settings: { first_party: false }, redirect_urls: [callback] } },
    url: `<server>/oidc/authorize?client_id=<oauth-app-id>&redirect_uri=${callback}&response_type=code&scope=openid%20email%20profile&state=<state>&code_challenge=<generated-challenge>&code_challenge_method=S256`,
    account: 'is signed in and has not allowed this client these scopes before',
  },
  mocksFrom: ['consent-claims-flow.spec.ts'],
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
    await page.route(returned, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: standInPage('<h1>Ledger Sync</h1><p>Connected as mailbox@example.com</p>'),
      }),
    );
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'See what the client asks for',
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
      title: 'Allow and return to the client',
      run: async (page) => {
        await page.getByRole('button', { name: 'Allow', exact: true }).click();
        await expect(page.getByText('Connected as mailbox@example.com', { exact: true })).toBeVisible();
        await expect(page).toHaveURL(returned);
        expect(decisions).toEqual([{ csrf: 'consent-csrf', body: { granted_scopes: ['openid', 'email'] } }]);
      },
    },
  ],
});
