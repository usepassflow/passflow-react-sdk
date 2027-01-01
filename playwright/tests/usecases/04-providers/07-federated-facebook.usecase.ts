import { expect } from '../../../fixture';
import { expectHostedLanding, type FederatedStart, federatedStart, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin } from '../../email-verification.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery, installServerKeys } from '../../hosted-landing.helpers';

const hostedSignIn = `${appOrigin}/hosted/signin`;
let starts: FederatedStart[] = [];

usecase({
  id: 'federated-facebook',
  title: 'Sign in with Facebook',
  surface: 'hosted',
  family: 'federated',
  description:
    'The hosted login sends the user to Facebook. Facebook sends them back, and the hosted login signs them in with the tokens the server returns.',
  summary: 'The hosted login sends the user to Facebook and signs them in when they come back.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login/facebook#check-that-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'fim', strategy: { fim_type: 'facebook' } }],
      pkce_enabled: false,
      redirect_urls: ['<hosted sign-in page>'],
    },
    server: {
      federated: { facebook: { key: '<facebook-app-id>' } },
      login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>', redirect: '<hosted sign-in page>' } },
    },
    props: {
      PassflowProvider: { signInRequired: false },
      PassflowFlow: { pathPrefix: '/hosted', federatedDisplayMode: 'redirect', federatedLanding: 'login-page' },
    },
    url: '<hosted sign-in page>?state=<state>',
    account:
      'the App Secret of the Facebook app is saved in the server settings, and the provider lists the callback address of the server',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'federated-start-challenge.spec.ts', 'hosted-login-landing.spec.ts'],
  mocks: async (page, config) => {
    await installServerKeys(page);
    starts = await federatedStart(page, {
      path: '/auth/federated/start/facebook',
      provider: 'Facebook',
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
        await expect(page.getByRole('button', { name: /facebook/i })).toBeVisible();
      },
    },
    {
      title: 'Continue with Facebook',
      run: async (page) => {
        await page.getByRole('button', { name: /facebook/i }).click();
        await expect(page.getByRole('heading', { name: 'Facebook sign-in (simulated)' })).toBeVisible();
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
