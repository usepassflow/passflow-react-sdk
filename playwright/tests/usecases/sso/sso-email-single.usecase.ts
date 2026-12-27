import { expect } from '../../../fixture';
import { enterpriseLookup, expectHostedLanding, type FederatedStart, federatedStart, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin } from '../../email-verification.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery, installServerKeys } from '../../hosted-landing.helpers';

const hostedSignIn = `${appOrigin}/hosted/signin`;
let starts: FederatedStart[] = [];
let lookups: unknown[] = [];

const workEmail = 'ada@acme.example';
const startPath = '/auth/federated/start/conn_okta-1';

usecase({
  id: 'sso-email-single',
  title: 'Enterprise SSO: the email finds one connection',
  surface: 'hosted',
  family: 'sso',
  description:
    'The user chooses SSO and types a work email. One connection serves its domain, so the sign-in starts there at once, with no picker.',
  docs: 'https://docs.usepassflow.com/guides/authentication/saml-sign-in#start-the-sign-in-from-the-users-email',
  config: {
    app: { pkce_enabled: false, redirect_urls: ['<hosted sign-in page>'] },
    server: {
      login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>', redirect: '<hosted sign-in page>' } },
    },
    resources: {
      idp_connections: [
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
    props: {
      PassflowProvider: { signInRequired: false },
      PassflowFlow: { pathPrefix: '/hosted', federatedDisplayMode: 'redirect', federatedLanding: 'login-page' },
    },
    url: '<hosted sign-in page>?state=<state>',
    account:
      'the client secret of the Okta app is saved in the connection, and the connection is verified (signsInFor in server src/server/controller/connection/admission.go)',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'federated-start-challenge.spec.ts', 'hosted-login-landing.spec.ts'],
  mocks: async (page, config) => {
    await installServerKeys(page);
    starts = await federatedStart(page, {
      path: startPath,
      provider: 'Acme Okta',
      defaultRedirect: hostedSignIn,
    });
    lookups = await enterpriseLookup(page, [{ connection_id: 'okta-1', display_name: 'Acme Okta', protocol: 'oidc' }]);
    await installDiscovery(page);
    await serveApp(page, config.app, {
      defaults: { redirect: hostedSignIn },
      connections: [{ id: 'okta-1', name: 'acme-okta', provider: 'oidc' }],
    });
  },
  steps: [
    {
      title: 'Open the sign-in page',
      run: async (page) => {
        await page.goto('/hosted/signin?state=usecase-state');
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
      title: 'Continue to the identity provider',
      run: async (page) => {
        const start = page.waitForRequest((request) => new URL(request.url()).pathname === startPath);
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
        expect(new URL((await start).url()).searchParams.get('login_hint')).toBe(workEmail);
        await expect(page.getByRole('heading', { name: 'Acme Okta sign-in (simulated)' })).toBeVisible();
        expect(lookups).toEqual([{ email: workEmail }]);
        expect(starts).toEqual([{ method: 'GET', appId: DEFAULT_LOGIN_APP, state: 'usecase-state', redirectUrl: '' }]);
      },
    },
    {
      title: 'Come back signed in',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expectHostedLanding(page);
      },
    },
  ],
});
