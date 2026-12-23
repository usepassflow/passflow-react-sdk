import { type FederatedStart, federatedStart, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { appOrigin } from '../../email-verification.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery, installServerKeys, SIGNED_IN } from '../../hosted-landing.helpers';

const hostedSignIn = `${appOrigin}/hosted/signin`;
let starts: FederatedStart[] = [];

catalogueEntry({
  id: 'federated-microsoft',
  title: 'Sign in with Microsoft',
  surface: 'hosted',
  family: 'federated',
  description:
    'The hosted login sends the user to Microsoft and signs them in when they come back. The app admits accounts from the listed Entra directories only.',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login/microsoft#check-that-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'fim', strategy: { fim_type: 'microsoft' } }],
      microsoft_allowed_directory_ids: ['<tenant-id>'],
      pkce_enabled: false,
      redirect_urls: ['<hosted sign-in page>'],
    },
    server: {
      federated: { microsoft: { key: '<microsoft-client-id>' } },
      login_web_app: { default: { app_id: '<app-id>', redirect: '<hosted sign-in page>' } },
    },
    props: { PassflowFlow: { pathPrefix: '/hosted', federatedDisplayMode: 'redirect', federatedLanding: 'login-page' } },
    url: '<hosted sign-in page>?state=<state>',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'federated-start-challenge.spec.ts', 'hosted-login-landing.spec.ts'],
  mocks: async (page, config) => {
    await installServerKeys(page);
    starts = await federatedStart(page, {
      path: '/auth/federated/start/microsoft',
      provider: 'Microsoft',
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
        await expect(page.getByRole('button', { name: /microsoft/i })).toBeVisible();
      },
    },
    {
      title: 'Continue with Microsoft',
      run: async (page) => {
        await page.getByRole('button', { name: /microsoft/i }).click();
        await expect(page.getByRole('heading', { name: 'Microsoft sign-in (simulated)' })).toBeVisible();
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
