import { expect } from '../../../fixture';
import { expectHostedLanding, type FederatedStart, federatedStart, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin } from '../../email-verification.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery, installServerKeys } from '../../hosted-landing.helpers';
import settings from '../../responses/app-settings-google-native.json';

const hostedSignIn = `${appOrigin}/hosted/signin`;
let starts: FederatedStart[] = [];

usecase({
  id: 'federated-google-redirect',
  title: 'Sign in with Google on its own page',
  surface: 'hosted',
  family: 'federated',
  description:
    'In a browser with no account picker, a click on Google leaves the hosted login for Google, in every `federatedSignInMode`. Google sends the user back, and the hosted login signs them in with the tokens the server returns.',
  summary: 'A click on Google takes the user to Google, and the hosted login signs them in when they come back.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login/google#check-that-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'fim', strategy: { fim_type: 'google' } }],
      pkce_enabled: false,
      redirect_urls: ['<hosted sign-in page>'],
    },
    server: {
      federated: { google: { key: '<google-client-id>' } },
      login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>', redirect: '<hosted sign-in page>' } },
    },
    props: {
      PassflowProvider: { signInRequired: false },
      PassflowFlow: { pathPrefix: '/hosted', federatedDisplayMode: 'redirect', federatedLanding: 'login-page' },
    },
    url: '<hosted sign-in page>?state=<state>',
    account:
      'the client secret of the Google client is saved in the server settings, and the provider lists the callback address of the server',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'federated-start-challenge.spec.ts', 'hosted-login-landing.spec.ts'],
  mocks: async (page, config) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'IdentityCredential');
    });
    await installServerKeys(page);
    starts = await federatedStart(page, {
      path: '/auth/federated/start/google',
      provider: 'Google',
      defaultRedirect: hostedSignIn,
    });
    await installDiscovery(page);
    await serveApp(page, config.app, { defaults: { redirect: hostedSignIn }, google: settings.google });
  },
  steps: [
    {
      title: 'Open the sign-in page',
      run: async (page) => {
        await page.goto('/hosted/signin?state=usecase-state');
        await expect(page.getByRole('button', { name: /google/i })).toBeVisible();
      },
    },
    {
      title: 'Continue with Google',
      run: async (page) => {
        await page.getByRole('button', { name: /google/i }).click();
        await expect(page.getByRole('heading', { name: 'Google sign-in (simulated)' })).toBeVisible();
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
