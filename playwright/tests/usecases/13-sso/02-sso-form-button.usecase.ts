import { expect } from '../../../fixture';
import { expectHostedLanding, serveApp, ssoStart } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin } from '../../email-verification.helpers';
import { installDiscovery, installServerKeys, NEVER_STORED, signedTokens } from '../../hosted-landing.helpers';
import { connectionBeside, okta } from '../../sso.helpers';

const hostedSignIn = `${appOrigin}/hosted/signin`;
let starts: Record<string, string>[] = [];

usecase({
  id: 'sso-form-button',
  title: 'An SSO button on the sign-in form',
  surface: 'hosted',
  family: 'sso',
  description:
    'A connection of the whole service is a button on the sign-in form, under the password. One click goes to the identity provider, with no email to type first.',
  summary: 'A connection of the whole service is a button under the password, and one click goes to the identity provider.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#sign-in-through-an-sso-connection',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      pkce_enabled: false,
      redirect_urls: ['<hosted sign-in page>'],
      supports_sso: true,
    },
    server: {
      login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>', redirect: '<hosted sign-in page>' } },
    },
    resources: {
      idp_connections: [
        {
          name: 'acme-okta',
          display_name: 'Okta',
          protocol: 'oidc',
          provider: 'oidc',
          enabled: true,
          modes: { broker: true },
          issuer: 'https://idp.acme.example',
          upstream_oidc: { client_id: '<okta-client-id>' },
        },
      ],
    },
    props: {
      PassflowProvider: { signInRequired: false },
      PassflowFlow: { pathPrefix: '/hosted', federatedDisplayMode: 'redirect', federatedLanding: 'login-page' },
    },
    url: '<hosted sign-in page>?state=<state>',
    account: 'the connection is for the whole service, not for one company, and the app offers SSO beside its other ways to sign in',
  },
  mocksFrom: ['sso.helpers.ts', 'hosted-landing.helpers.ts', 'sso-sign-in-form.spec.ts'],
  mocks: async (page, config) => {
    await installServerKeys(page);
    starts = await ssoStart(page, 'Okta', ({ redirect_url, state = '' }) => {
      const tokens = new URLSearchParams({ ...signedTokens(), state });
      return `${redirect_url || hostedSignIn}?user_state=${NEVER_STORED}#${tokens}`;
    });
    await installDiscovery(page);
    await serveApp(page, config.app, {
      defaults: { redirect: hostedSignIn },
      sso: { enabled: true, only: false, connections: [okta] },
    });
  },
  steps: [
    {
      title: 'Open the sign-in page',
      run: async (page) => {
        await page.goto('/hosted/signin?state=usecase-state');
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
        await expect(connectionBeside(page)).toBeEnabled();
      },
    },
    {
      title: 'Choose the connection',
      run: async (page) => {
        await connectionBeside(page).click();
        await expect(page.getByRole('heading', { name: 'Okta sign-in (simulated)' })).toBeVisible();
        expect(starts).toEqual([expect.objectContaining({ connection_id: okta.id, state: 'usecase-state' })]);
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
