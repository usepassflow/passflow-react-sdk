import { type FederatedStart, federatedStart, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { appOrigin } from '../../email-verification.helpers';
import { installServerKeys, signedTokens } from '../../hosted-landing.helpers';

const email = 'mailbox@example.com';
const appSignIn = `${appOrigin}/in-app/signin`;
let starts: FederatedStart[] = [];

catalogueEntry({
  id: 'federated-google-embedded',
  title: 'Sign in with Google inside your own app',
  surface: 'sdk',
  family: 'federated',
  description:
    'An app shows the sign-in form on its own page. Google sends the user back to the sign-in path of that page, and the page then shows who is signed in.',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login/google#check-that-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'fim', strategy: { fim_type: 'google' } }],
      pkce_enabled: false,
      redirect_urls: ['<your app page>/signin'],
    },
    server: { federated: { google: { key: '<google-client-id>' } } },
    // The sign-in path of the page that mounts the flow, not the page's own address.
    props: { PassflowProvider: { appId: '<app-id>' }, PassflowFlow: { successAuthRedirect: '<your app page>/signin' } },
    url: '<your app page>',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'federated-start-challenge.spec.ts', 'in-app-sign-in.spec.ts'],
  mocks: async (page, config) => {
    await installServerKeys(page);
    starts = await federatedStart(page, {
      path: '/auth/federated/start/google',
      provider: 'Google',
      defaultRedirect: appSignIn,
      answer: (start) => signedTokens(undefined, [start.appId], email),
    });
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the app signed out',
      run: async (page) => {
        await page.goto(`/in-app?to=${encodeURIComponent(appSignIn)}`);
        await expect(page.getByRole('button', { name: /google/i })).toBeVisible();
      },
    },
    {
      title: 'Continue with Google',
      run: async (page) => {
        await page.getByRole('button', { name: /google/i }).click();
        await expect(page.getByRole('heading', { name: 'Google sign-in (simulated)' })).toBeVisible();
        expect(starts).toEqual([{ method: 'GET', appId: 'test_app_id', state: '', redirectUrl: appSignIn }]);
      },
    },
    {
      title: 'Come back to the app signed in',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expect(page.getByRole('button', { name: email })).toBeVisible();
        const url = new URL(page.url());
        expect(url.pathname).toBe('/in-app/signin');
        expect(url.hash).toBe('');
        expect(page.url()).not.toContain('access_token');
        expect(url.searchParams.has('user_state')).toBe(false);
      },
    },
  ],
});
