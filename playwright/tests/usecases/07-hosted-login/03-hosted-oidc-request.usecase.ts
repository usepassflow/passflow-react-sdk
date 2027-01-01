import { expect } from '../../../fixture';
import { expectAtOtherApp, serveApp, serveOtherApp, signInWithPassword, totpWithoutDeviceTrust } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { corsHeaders, factorPaths, installEnrollmentBoundary, onFactorPost } from '../../enrollment-contract.helpers';
import { installDiscovery } from '../../hosted-landing.helpers';
import { callback, mockHostedParent, parent } from '../../two-factor-parent.helpers';

const returned = `${callback}?code=rp-code&state=rp-state&iss=${encodeURIComponent('https://auth.example.com')}`;
let landings: Awaited<ReturnType<typeof serveOtherApp>> = [];
let codes: unknown[] = [];

usecase({
  id: 'hosted-oidc-request',
  title: 'Finish an OpenID Connect sign-in on the hosted login',
  surface: 'hosted',
  family: 'hosted',
  description:
    'An app starts an OpenID Connect sign-in and the server opens the hosted login for it. The user signs in with a password and an authenticator code, and the browser goes back to the app with a one-time code, its state and the server that issued them.',
  summary: 'The user signs in with a password and an authenticator code, and the browser goes back to the app with a code.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/reference/api/two-factor#a-sign-in-that-finishes-an-oidc-request',
  config: {
    app: {
      redirect_urls: [callback],
      oidc_settings: { first_party: true },
      two_factor_settings: { policy: 'required', enabled_methods: ['totp'] },
    },
    url: `<server>/oidc/authorize?client_id=<app-id>&redirect_uri=${callback}&response_type=code&scope=openid&state=<state>&code_challenge=<generated-challenge>&code_challenge_method=S256`,
    account: 'has an authenticator app set up, so the sign-in asks for its code',
  },
  mocksFrom: [
    'two-factor-parent.helpers.ts',
    'hosted-landing.helpers.ts',
    'enrollment-contract.helpers.ts',
    'two-factor-parent-answer.spec.ts',
  ],
  mocks: async (page, config) => {
    codes = [];
    await installEnrollmentBoundary(page);
    await totpWithoutDeviceTrust(page);
    await mockHostedParent(page);
    landings = await serveOtherApp(page, callback);
    await onFactorPost(page, factorPaths.totp, (route) => {
      codes.push(route.request().postDataJSON());
      return route.fulfill({
        headers: corsHeaders,
        json: { redirect_url: returned },
      });
    });
    await installDiscovery(page);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in page for the request',
      run: async (page) => {
        await page.goto(`/hosted/signin?parent_challenge_id=${parent}`);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Sign in with email and password',
      run: async (page) => {
        await signInWithPassword(page);
        await expect(page).toHaveURL((url) => url.pathname === '/hosted/two-factor-verify');
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        await expect(page.getByRole('switch', { name: 'Trust this device' })).toHaveCount(0);
      },
    },
    {
      title: 'Type the authenticator code and return to the app',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await expectAtOtherApp(page, returned);
        expect(landings.map((landing) => [landing.method(), landing.url()])).toEqual([['GET', returned]]);
        expect(codes).toHaveLength(1);
        expect(codes[0]).toMatchObject({ parent_challenge_id: parent, code: '123456' });
      },
    },
  ],
});
