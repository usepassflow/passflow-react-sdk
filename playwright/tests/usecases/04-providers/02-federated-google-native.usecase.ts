import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, jwt, tokens } from '../../email-verification.helpers';
import { complete, fallback, openForm, setupNative, start } from '../../google-native.helpers';
import settings from '../../responses/app-settings-google-native.json';

const answer = tokens();
const pickerCall = { mode: 'active', mediation: 'required', configURL: settings.google.fedcm_active_config_url };
let native: Awaited<ReturnType<typeof setupNative>>;

usecase({
  id: 'federated-google-native',
  title: "Sign in with Google in the browser's account picker",
  surface: 'sdk',
  family: 'federated',
  description:
    'A click on the Google button opens the account picker of the browser, and the user is signed in with no redirect. After closing the picker, the next click opens it again (`federatedSignInMode` `native`, the default). The picker is part of the browser, so no screenshot shows it.',
  summary: "A click on Google opens the browser's account picker, and the user is signed in without leaving the page.",
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login/google#let-users-pick-their-account-without-leaving-your-page',
  config: {
    app: { auth_strategies: [{ type: 'fim', strategy: { fim_type: 'google' } }], pkce_enabled: false },
    server: { federated: { google: { key: '<google-client-id>' } } },
    resources: {
      'OAuth client in the Google Cloud console': { 'Authorized JavaScript origins': ['<app-origin>'] },
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['google-native.helpers.ts', 'google-native.spec.ts'],
  mocks: async (page, config) => {
    native = await setupNative(page, { onlyGoogle: true, behaviour: 'network-error' });
    await serveApp(page, config.app, { google: settings.google });
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await openForm(page);
        await expect(page.getByRole('button', { name: /google/i })).toBeEnabled();
        expect(native.calls).toEqual([]);
      },
    },
    {
      title: 'Choose Google and close the account picker',
      run: async (page) => {
        await page.getByRole('button', { name: /google/i }).click();
        await expect.poll(() => native.calls).toMatchObject([pickerCall]);
        await expect(page.getByRole('button', { name: /google/i })).toBeEnabled();
        expect(native.count(complete)).toBe(0);
        expect(native.count(fallback)).toBe(0);
      },
    },
    {
      title: 'Choose Google again and wait for the account picker',
      run: async (page) => {
        await page.evaluate(() => {
          window.__fedcm.behaviour = 'hold';
        });
        await page.getByRole('button', { name: /google/i }).click();
        await expect.poll(() => native.calls).toMatchObject([pickerCall, pickerCall]);
        await expect(page.getByRole('button', { name: /google/i })).toHaveAttribute('aria-busy', 'true');
        expect(native.count(start)).toBe(2);
        expect(native.count(complete)).toBe(0);
      },
    },
    {
      title: 'Pick the account and be signed in',
      run: async (page) => {
        const completed = page.waitForRequest((request) => new URL(request.url()).pathname === complete);
        await page.evaluate(() => window.__fedcm.release?.());
        expect((await completed).postDataJSON()).toEqual({ challenge_id: 'native-1', id_token: jwt({ nonce: 'nonce-1' }) });
        await expectSignedIn(page, answer);
        expect(native.count(complete)).toBe(1);
        expect(native.count(fallback)).toBe(0);
      },
    },
  ],
});
