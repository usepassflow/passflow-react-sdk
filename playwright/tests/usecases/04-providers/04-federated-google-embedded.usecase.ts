import { expect } from '../../../fixture';
import { type FederatedStart, federatedStart, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin } from '../../email-verification.helpers';
import { stubFedCM } from '../../google-native.helpers';
import { installServerKeys, signedTokens } from '../../hosted-landing.helpers';
import { expectSignedInCard } from '../../screen-frame.helpers';
import settings from '../../responses/app-settings-google-native.json';

const email = 'mailbox@example.com';
const appPage = `${appOrigin}/in-app`;
let starts: FederatedStart[] = [];
let picker: Awaited<ReturnType<typeof stubFedCM>>;

usecase({
  id: 'federated-google-embedded',
  title: 'Sign in with Google from the form in your app',
  surface: 'sdk',
  family: 'federated',
  description:
    'An app shows the sign-in form on its own page and sets `federatedSignInMode` to `redirect`, so Google never opens the account picker of the browser. Google sends the user back to that page, which then shows who is signed in.',
  summary: 'The app shows the sign-in form on its own page, and Google sends the user back to that page.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login/google#choose-what-a-click-does',
  config: {
    app: {
      auth_strategies: [{ type: 'fim', strategy: { fim_type: 'google' } }],
      pkce_enabled: false,
      redirect_urls: ['<your app page>'],
    },
    server: { federated: { google: { key: '<google-client-id>' } } },
    props: {
      PassflowProvider: { signInRequired: false, appId: '<app-id>', federatedSignInMode: 'redirect' },
      PassflowFlow: { redirectUrl: '<your app page>' },
    },
    url: '<your app page>',
    account:
      'the client secret of the Google client is saved in the server settings, and the provider lists the callback address of the server',
  },
  mocksFrom: [
    'hosted-landing.helpers.ts',
    'google-native.helpers.ts',
    'federated-start-challenge.spec.ts',
    'in-app-sign-in.spec.ts',
  ],
  mocks: async (page, config) => {
    // The browser and the app could both use the picker: only the prop turns it off.
    picker = await stubFedCM(page, 'hold');
    await installServerKeys(page);
    starts = await federatedStart(page, {
      path: '/auth/federated/start/google',
      provider: 'Google',
      defaultRedirect: appPage,
      answer: (start) => signedTokens(undefined, [start.appId], email),
    });
    await serveApp(page, config.app, { google: settings.google });
  },
  steps: [
    {
      title: 'Open the app signed out',
      run: async (page) => {
        await page.goto(`/in-app?google=redirect&to=${encodeURIComponent(appPage)}`);
        await expect(page.getByRole('button', { name: /google/i })).toBeVisible();
      },
    },
    {
      title: 'Continue with Google',
      run: async (page) => {
        await page.getByRole('button', { name: /google/i }).click();
        await expect(page.getByRole('heading', { name: 'Google sign-in (simulated)' })).toBeVisible();
        expect(picker.calls).toEqual([]);
        expect(starts).toEqual([{ method: 'GET', appId: 'test_app_id', state: '', redirectUrl: appPage }]);
      },
    },
    {
      title: 'Come back to the app signed in',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expectSignedInCard(page, page.getByRole('button', { name: email }));
        const url = new URL(page.url());
        expect(url.pathname).toBe('/in-app/signin');
        expect(url.hash).toBe('');
        expect(page.url()).not.toContain('access_token');
        expect(url.searchParams.has('user_state')).toBe(false);
      },
    },
  ],
});
