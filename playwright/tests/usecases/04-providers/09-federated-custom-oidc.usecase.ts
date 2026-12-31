import { expect } from '../../../fixture';
import { expectHostedLanding, type FederatedStart, federatedStart, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin } from '../../email-verification.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery, installServerKeys } from '../../hosted-landing.helpers';

const hostedSignIn = `${appOrigin}/hosted/signin`;
let starts: FederatedStart[] = [];

usecase({
  id: 'federated-custom-oidc',
  title: 'Sign in with your own OpenID Connect provider',
  surface: 'hosted',
  ownServer: true,
  family: 'federated',
  description:
    'The hosted login sends the user to the OpenID Connect provider that the server is set up with, and signs them in when they come back. A server has one such provider, named oidc in the config. The button says Another account.',
  summary: 'The user chooses Another account, signs in at the provider, and the hosted login finishes the sign-in.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login/custom-oidc#check-that-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'fim', strategy: { fim_type: 'oidc' } }],
      pkce_enabled: false,
      redirect_urls: ['<hosted sign-in page>'],
    },
    server: {
      federated: { oidc: { key: '<oidc-client-id>', other: 'https://idp.example/.well-known/openid-configuration' } },
      login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>', redirect: '<hosted sign-in page>' } },
    },
    props: {
      PassflowProvider: { signInRequired: false },
      PassflowFlow: { pathPrefix: '/hosted', federatedDisplayMode: 'redirect', federatedLanding: 'login-page' },
    },
    url: '<hosted sign-in page>?state=<state>',
    account:
      'the client secret of the OIDC client is saved in the server settings, and the provider lists the callback address of the server',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'federated-start-challenge.spec.ts', 'hosted-login-landing.spec.ts'],
  mocks: async (page, config) => {
    await installServerKeys(page);
    starts = await federatedStart(page, {
      path: '/auth/federated/start/oidc',
      provider: 'OIDC provider',
      defaultRedirect: hostedSignIn,
    });
    await installDiscovery(page);
    await serveApp(page, config.app, { defaults: { redirect: hostedSignIn } });
  },
  steps: [
    {
      title: 'Open the sign-in page',
      run: async (page) => {
        await page.goto('/hosted/signin?state=usecase-state');
        await expect(page.getByRole('button', { name: 'Another account', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Continue with the provider',
      run: async (page) => {
        await page.getByRole('button', { name: 'Another account', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'OIDC provider sign-in (simulated)' })).toBeVisible();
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
