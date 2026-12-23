import { type FederatedStart, federatedStart, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { appOrigin, jwt, tokens } from '../../email-verification.helpers';
import {
  corsHeaders,
  factorChallenge,
  factorPaths,
  installEnrollmentBoundary,
  onFactorPost,
  onState,
} from '../../enrollment-contract.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery, SIGNED_IN } from '../../hosted-landing.helpers';

const hostedSignIn = `${appOrigin}/hosted/signin`;
let starts: FederatedStart[] = [];
let codes: { app?: string; body: unknown }[] = [];

catalogueEntry({
  id: 'hosted-federated-2fa',
  title: 'Hosted login: social sign-in then second factor',
  surface: 'hosted',
  family: 'hosted',
  description:
    'The user signs in with Google on the hosted login, and the app requires a second factor. Google sends the user back, the page asks for the authenticator code, and the user is signed in.',
  docs: 'https://docs.usepassflow.com/guides/authentication/social-login#how-strong-it-is',
  config: {
    app: {
      auth_strategies: [{ type: 'fim', strategy: { fim_type: 'google' } }],
      pkce_enabled: false,
      redirect_urls: ['<hosted sign-in page>'],
      two_factor_settings: { policy: 'required', enabled_methods: ['totp', 'recovery_codes'] },
    },
    server: {
      federated: { google: { key: '<google-client-id>' } },
      login_web_app: { default: { app_id: '<app-id>', redirect: '<hosted sign-in page>' } },
    },
    props: { PassflowFlow: { pathPrefix: '/hosted', federatedDisplayMode: 'redirect', federatedLanding: 'login-page' } },
    url: '<hosted sign-in page>?state=<state>',
    account: 'has an authenticator app set up, so the sign-in asks for its code',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'enrollment-contract.helpers.ts', 'hosted-login-landing.spec.ts'],
  mocks: async (page, config) => {
    codes = [];
    await installEnrollmentBoundary(page);
    // The server always says whether the sign-in may trust the device. Here the app has device trust off.
    const noTrust = { totp_digits: 6, device_trust_available: false };
    await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', ...noTrust } }));
    await onFactorPost(page, factorPaths.challenge, (route) =>
      route.fulfill({ headers: corsHeaders, json: factorChallenge(noTrust) }),
    );
    await onFactorPost(page, factorPaths.totp, (route) => {
      codes.push({ app: route.request().headers()['x-passflow-clientid'], body: route.request().postDataJSON() });
      return route.fulfill({ headers: corsHeaders, json: tokens() });
    });
    starts = await federatedStart(page, {
      path: '/auth/federated/start/google',
      provider: 'Google',
      defaultRedirect: hostedSignIn,
      answer: (start) => ({ tfa_token: jwt({ type: '2fa', aud: [start.appId], challenge_id: 'federated-factor' }) }),
    });
    await installDiscovery(page);
    await serveApp(page, config.app, { defaults: { redirect: hostedSignIn } });
  },
  steps: [
    {
      title: 'Open the sign-in page',
      run: async (page) => {
        await page.goto('/hosted/signin?state=catalogue-state');
        await expect(page.getByRole('button', { name: /google/i })).toBeVisible();
      },
    },
    {
      title: 'Continue with Google',
      run: async (page) => {
        await page.getByRole('button', { name: /google/i }).click();
        await expect(page.getByRole('heading', { name: 'Google sign-in (simulated)' })).toBeVisible();
        expect(starts).toHaveLength(1);
        expect(starts[0]).toMatchObject({ method: 'GET', appId: DEFAULT_LOGIN_APP, state: 'catalogue-state' });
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
