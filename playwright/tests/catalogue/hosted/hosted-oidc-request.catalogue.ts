import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import {
  corsHeaders,
  factorChallenge,
  factorPaths,
  installEnrollmentBoundary,
  onFactorPost,
  onState,
} from '../../enrollment-contract.helpers';
import { installDiscovery } from '../../hosted-landing.helpers';
import { fillCredentials } from '../../passwordless-approval.helpers';
import { callback, expectAtRelyingParty, mockHostedParent, parent } from '../../two-factor-parent.helpers';

let landings: Awaited<ReturnType<typeof mockHostedParent>> = [];
let codes: unknown[] = [];

catalogueEntry({
  id: 'hosted-oidc-request',
  title: 'Hosted login finishes an OIDC sign-in request',
  surface: 'hosted',
  family: 'hosted',
  description:
    'An app starts an OpenID Connect sign-in and the server opens the hosted login for it. The user signs in with a password and an authenticator code, and the browser goes back to the app with a one-time code.',
  docs: 'https://docs.usepassflow.com/reference/api/two-factor#a-sign-in-that-finishes-an-oidc-request',
  config: {
    app: {
      redirect_urls: [callback],
      oidc_settings: { first_party: true },
      two_factor_settings: { policy: 'required', enabled_methods: ['totp', 'recovery_codes'] },
    },
    url: `<server>/oidc/authorize?client_id=<app-id>&redirect_uri=${callback}&response_type=code&scope=openid&state=<state>`,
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
    // The server always says whether the sign-in may trust the device. An OIDC request never may.
    const noTrust = { totp_digits: 6, device_trust_available: false };
    await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', ...noTrust } }));
    await onFactorPost(page, factorPaths.challenge, (route) =>
      route.fulfill({ headers: corsHeaders, json: factorChallenge(noTrust) }),
    );
    landings = await mockHostedParent(page);
    await onFactorPost(page, factorPaths.totp, (route) => {
      codes.push(route.request().postDataJSON());
      return route.fulfill({
        headers: corsHeaders,
        json: { redirect_url: `${callback}?code=rp-code&state=rp-state` },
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
        await fillCredentials(page);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect(page).toHaveURL((url) => url.pathname === '/hosted/two-factor-verify');
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        await expect(page.getByRole('switch', { name: 'Trust this device' })).toHaveCount(0);
      },
    },
    {
      title: 'Type the authenticator code and return to the app',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await expectAtRelyingParty(page, landings);
        expect(landings[0]).toMatchObject({ method: 'GET', url: `${callback}?code=rp-code&state=rp-state` });
        expect(codes).toHaveLength(1);
        expect(codes[0]).toMatchObject({ parent_challenge_id: parent });
      },
    },
  ],
});
