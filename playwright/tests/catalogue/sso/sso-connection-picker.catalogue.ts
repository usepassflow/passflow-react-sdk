import { type FederatedStart, federatedStart, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { appOrigin } from '../../email-verification.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery, installServerKeys, SIGNED_IN } from '../../hosted-landing.helpers';

const hostedSignIn = `${appOrigin}/hosted/signin`;
let starts: FederatedStart[] = [];
let lookups: unknown[] = [];

const workEmail = 'ada@acme.example';
const startPath = '/auth/federated/start/conn_okta-1';

catalogueEntry({
  id: 'sso-connection-picker',
  title: 'Enterprise SSO: pick one of several connections',
  surface: 'hosted',
  family: 'sso',
  description:
    'The user chooses SSO and types a work email. Several connections serve its domain, so the page lists them and the user picks one.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#sign-in-through-an-sso-connection',
  config: {
    app: { pkce_enabled: false, redirect_urls: ['<hosted sign-in page>'] },
    server: { login_web_app: { default: { app_id: '<app-id>', redirect: '<hosted sign-in page>' } } },
    resources: {
      idp_connections: [
        {
          name: 'acme-entra',
          display_name: 'Acme Entra ID',
          protocol: 'saml',
          provider: 'saml',
          enabled: true,
          modes: { broker: true },
          saml: {
            idp_entity_id: 'https://entra.acme.example/saml',
            sso_url: 'https://entra.acme.example/saml/sso',
            idp_certificates: ['<idp-certificate>'],
            email_attribute: '<email-attribute>',
          },
          domains: ['acme.example'],
          app_ids: ['<app-id>'],
          hidden_from_picker: false,
        },
        {
          name: 'acme-okta',
          display_name: 'Acme Okta',
          protocol: 'oidc',
          provider: 'oidc',
          enabled: true,
          modes: { broker: true },
          issuer: 'https://idp.acme.example',
          upstream_oidc: { client_id: '<okta-client-id>' },
          domains: ['acme.example'],
          app_ids: ['<app-id>'],
          hidden_from_picker: false,
        },
      ],
    },
    props: { PassflowFlow: { pathPrefix: '/hosted', federatedDisplayMode: 'redirect', federatedLanding: 'login-page' } },
    url: '<hosted sign-in page>?state=<state>',
    account: 'both connections are verified (signsInFor in server/controller/connection/admission.go)',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'federated-start-challenge.spec.ts', 'hosted-login-landing.spec.ts'],
  mocks: async (page, config) => {
    lookups = [];
    await installServerKeys(page);
    starts = await federatedStart(page, {
      path: startPath,
      provider: 'Acme Okta',
      defaultRedirect: hostedSignIn,
    });
    await page.route(
      (url) => url.pathname === '/auth/enterprise/resolve',
      (route) => {
        lookups.push(route.request().postDataJSON());
        return route.fulfill({
          json: {
            available: true,
            connections: [
              { connection_id: 'entra-1', display_name: 'Acme Entra ID', protocol: 'saml' },
              { connection_id: 'okta-1', display_name: 'Acme Okta', protocol: 'oidc' },
            ],
          },
        });
      },
    );
    await installDiscovery(page);
    await serveApp(page, config.app, {
      defaults: { redirect: hostedSignIn },
      connections: [
        { id: 'entra-1', name: 'acme-entra', provider: 'saml' },
        { id: 'okta-1', name: 'acme-okta', provider: 'oidc' },
      ],
    });
  },
  steps: [
    {
      title: 'Open the sign-in page',
      run: async (page) => {
        await page.goto('/hosted/signin?state=catalogue-state');
        await expect(page.getByRole('button', { name: 'Sign In with SSO', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Choose SSO and type the work email',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign In with SSO', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Sign In with SSO', exact: true })).toBeVisible();
        await page.getByRole('textbox', { name: 'Email', exact: true }).fill(workEmail);
        await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'See the connections for the email',
      run: async (page) => {
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Choose how to sign in', exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Acme Entra ID', exact: true })).toBeEnabled();
        await expect(page.getByRole('button', { name: 'Acme Okta', exact: true })).toBeEnabled();
        expect(lookups).toEqual([{ email: workEmail }]);
        expect(starts).toEqual([]);
      },
    },
    {
      title: 'Pick a connection',
      run: async (page) => {
        const start = page.waitForRequest((request) => new URL(request.url()).pathname === startPath);
        await page.getByRole('button', { name: 'Acme Okta', exact: true }).click();
        expect(new URL((await start).url()).searchParams.get('login_hint')).toBe(workEmail);
        await expect(page.getByRole('heading', { name: 'Acme Okta sign-in (simulated)' })).toBeVisible();
        expect(starts).toEqual([{ method: 'GET', appId: DEFAULT_LOGIN_APP, state: 'catalogue-state', redirectUrl: '' }]);
      },
    },
    {
      title: 'Come back signed in',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expect(page.getByRole('heading', { name: SIGNED_IN })).toBeVisible();
        const url = new URL(page.url());
        expect(url.pathname).toBe('/hosted/signin');
        expect(url.hash).toBe('');
        expect(page.url()).not.toContain('access_token');
      },
    },
  ],
});
