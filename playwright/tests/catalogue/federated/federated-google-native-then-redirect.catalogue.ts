import { type FederatedStart, federatedStart, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { successUrl, tokens } from '../../email-verification.helpers';
import { complete, fallback, openForm, setupNative } from '../../google-native.helpers';
import settings from '../../responses/app-settings-google-native.json';

const answer = tokens();
let native: Awaited<ReturnType<typeof setupNative>>;
let starts: FederatedStart[] = [];

catalogueEntry({
  id: 'federated-google-native-then-redirect',
  title: 'Sign in with Google: the account picker first, then the redirect',
  surface: 'sdk',
  family: 'federated',
  description:
    'With `federatedSignInMode` `native-then-redirect`, a click on Google opens the account picker of the browser. If the user closes it, the next click goes to Google instead. The picker is part of the browser, so no screenshot shows it.',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login/google#native-sign-in-in-an-app-built-with-the-sdks',
  config: {
    app: { auth_strategies: [{ type: 'fim', strategy: { fim_type: 'google' } }], pkce_enabled: false },
    server: { federated: { google: { key: '<google-client-id>' } } },
    resources: {
      'OAuth client in the Google Cloud console': { 'Authorized JavaScript origins': ['<app-origin>'] },
    },
    props: {
      PassflowProvider: { appId: '<app-id>', federatedSignInMode: 'native-then-redirect' },
      PassflowFlow: { pathPrefix: '/google-native-then-redirect' },
    },
    account:
      'the client secret of the Google client is saved in the server settings, and the provider lists the callback address of the server',
  },
  mocksFrom: ['google-native.helpers.ts', 'google-native.spec.ts', 'federated-start-challenge.spec.ts'],
  mocks: async (page, config) => {
    native = await setupNative(page, { onlyGoogle: true, behaviour: 'network-error' });
    starts = await federatedStart(page, {
      path: fallback,
      provider: 'Google',
      defaultRedirect: successUrl,
      answer: () => ({ access_token: answer.access_token }),
    });
    await serveApp(page, config.app, { google: settings.google });
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await openForm(page, '/google-native-then-redirect/signin');
        await expect(page.getByRole('button', { name: /google/i })).toBeEnabled();
        expect(native.calls).toEqual([]);
      },
    },
    {
      title: 'Choose Google and close the account picker',
      run: async (page) => {
        await page.getByRole('button', { name: /google/i }).click();
        await expect.poll(() => native.calls).toMatchObject([{ mode: 'active' }]);
        await expect(page.getByRole('button', { name: /google/i })).toBeEnabled();
        expect(starts).toEqual([]);
      },
    },
    {
      title: 'Choose Google again and go to Google',
      run: async (page) => {
        await page.getByRole('button', { name: /google/i }).click();
        await expect(page.getByRole('heading', { name: 'Google sign-in (simulated)' })).toBeVisible();
        expect(starts).toMatchObject([{ method: 'GET', appId: 'test_app_id' }]);
        expect(native.calls).toHaveLength(1);
        expect(native.count(complete)).toBe(0);
      },
    },
    {
      title: 'Come back signed in',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expect(page.getByRole('heading', { name: 'Authentication complete' })).toBeVisible();
        expect(decodeURIComponent(page.url())).toContain(answer.access_token);
      },
    },
  ],
});
