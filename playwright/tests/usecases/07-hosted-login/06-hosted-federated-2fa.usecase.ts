import { expect } from '../../../fixture';
import { type FederatedStart, federatedStart, serveApp, totpWithoutDeviceTrust } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin, jwt, tokens } from '../../email-verification.helpers';
import { corsHeaders, factorPaths, installEnrollmentBoundary, onFactorPost } from '../../enrollment-contract.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery, SIGNED_IN } from '../../hosted-landing.helpers';

const hostedSignIn = `${appOrigin}/hosted/signin`;
let starts: FederatedStart[] = [];
let codes: { app?: string; body: unknown }[] = [];

usecase({
  id: 'hosted-federated-2fa',
  title: 'Social sign-in, then a second factor',
  surface: 'hosted',
  family: 'hosted',
  description:
    'The user signs in with Google on the hosted login, and the app requires a second factor. Google sends the user back, the page asks for the authenticator code, and the user is signed in.',
  summary: 'The user signs in with Google on the hosted login, then types the authenticator code the app asks for.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login#how-strong-it-is',
  config: {
    app: {
      auth_strategies: [{ type: 'fim', strategy: { fim_type: 'google' } }],
      pkce_enabled: false,
      redirect_urls: ['<hosted sign-in page>'],
      two_factor_settings: { policy: 'required', enabled_methods: ['totp'] },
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
      'has an authenticator app set up, so the sign-in asks for its code; the client secret of the Google client is saved in the server settings, and the provider lists the callback address of the server',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'enrollment-contract.helpers.ts', 'hosted-login-landing.spec.ts'],
  mocks: async (page, config) => {
    codes = [];
    await installEnrollmentBoundary(page);
    await totpWithoutDeviceTrust(page);
    await onFactorPost(page, factorPaths.totp, (route) => {
      codes.push({ app: route.request().headers()['x-passflow-clientid'], body: route.request().postDataJSON() });
      return route.fulfill({ headers: corsHeaders, json: tokens() });
    });
    starts = await federatedStart(page, {
      path: '/auth/federated/start/google',
      provider: 'Google',
      defaultRedirect: hostedSignIn,
      answer: (start) => ({
        tfa_token: jwt({
          type: '2fa',
          aud: ['https://auth.example.test/auth/2fa'],
          challenge_app_id: start.appId,
          challenge_id: 'federated-factor',
        }),
      }),
    });
    await installDiscovery(page);
    await serveApp(page, config.app, { defaults: { redirect: hostedSignIn } });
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
        expect(starts).toHaveLength(1);
        expect(starts[0]).toMatchObject({ method: 'GET', appId: DEFAULT_LOGIN_APP, state: 'usecase-state' });
      },
    },
    {
      title: 'Come back to the second factor',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expect(page).toHaveURL((url) => url.pathname === '/hosted/two-factor-verify');
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        await expect(page.getByRole('switch', { name: 'Trust this device' })).toHaveCount(0);
        expect(page.url()).not.toContain('tfa_token');
        expect(new URL(page.url()).searchParams.has('user_state')).toBe(false);
      },
    },
    {
      title: 'Type the authenticator code',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await expect(page.getByText(SIGNED_IN)).toBeVisible();
        expect(page.url()).not.toContain('access_token');
        expect(codes).toHaveLength(1);
        expect(codes[0]?.app).toBe(DEFAULT_LOGIN_APP);
        expect(JSON.stringify(codes[0]?.body)).toContain('123456');
      },
    },
  ],
});
