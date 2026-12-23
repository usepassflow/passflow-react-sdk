import { type FederatedStart, federatedStart, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { appOrigin } from '../../email-verification.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery, installServerKeys, SIGNED_IN } from '../../hosted-landing.helpers';

const hostedSignIn = `${appOrigin}/hosted/signin`;
let starts: FederatedStart[] = [];

catalogueEntry({
  id: 'federated-x',
  title: 'Sign in with X',
  surface: 'hosted',
  family: 'federated',
  description:
    'The hosted login sends the user to X and signs them in when they come back. The provider name is twitter, and the button says so too.',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login/x#check-that-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'fim', strategy: { fim_type: 'twitter' } }],
      pkce_enabled: false,
      redirect_urls: ['<hosted sign-in page>'],
    },
    server: {
      federated: { twitter: { key: '<x-api-key>' } },
      login_web_app: { default: { app_id: '<app-id>', redirect: '<hosted sign-in page>' } },
    },
    props: { PassflowFlow: { pathPrefix: '/hosted', federatedDisplayMode: 'redirect', federatedLanding: 'login-page' } },
    url: '<hosted sign-in page>?state=<state>',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'federated-start-challenge.spec.ts', 'hosted-login-landing.spec.ts'],
  mocks: async (page, config) => {
    await installServerKeys(page);
    starts = await federatedStart(page, {
      path: '/auth/federated/start/twitter',
      provider: 'X',
      defaultRedirect: hostedSignIn,
    });
    await installDiscovery(page);
    await serveApp(page, config.app, { defaults: { redirect: hostedSignIn } });
  },
  steps: [
    {
      title: 'Open the sign-in page',
      run: async (page) => {
        await page.goto('/hosted/signin?state=catalogue-state');
        await expect(page.getByRole('button', { name: /twitter/i })).toBeVisible();
      },
    },
    {
      title: 'Continue with X',
      run: async (page) => {
        await page.getByRole('button', { name: /twitter/i }).click();
        await expect(page.getByRole('heading', { name: 'X sign-in (simulated)' })).toBeVisible();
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
