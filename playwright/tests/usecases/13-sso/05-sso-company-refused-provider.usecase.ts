import { expect } from '../../../fixture';
import { expectAtOtherApp, serveApp, serveOtherApp, ssoStart, standInPage } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin } from '../../email-verification.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery } from '../../hosted-landing.helpers';
import { companyConnection, companyLoginButton, companyRequired, companyRequiredText } from '../../sso.helpers';
import { callback, mockHostedParent, parent } from '../../two-factor-parent.helpers';

const request = { appid: DEFAULT_LOGIN_APP, parent_challenge_id: parent };
const returned = `${callback}?code=rp-code&state=rp-state`;
const refusal = new URLSearchParams({
  ...request,
  error: companyRequired,
  message: 'Log in through your company.',
  connection_id: companyConnection,
});
let googleStarts: (string | null)[] = [];
let starts: Record<string, string>[] = [];
let landings: Awaited<ReturnType<typeof serveOtherApp>> = [];

usecase({
  id: 'sso-company-refused-provider',
  title: 'Google refused for a company email',
  surface: 'hosted',
  family: 'sso',
  description:
    "An app opens the hosted login. A new person picks Google with an email of a company that has a login of its own. The server refuses the account and sends the person back to the form, which offers the company's login. That login finishes the same request.",
  summary:
    "A new user picks Google with a company email, Passflow refuses the account, and the company's login on the same form finishes the sign-in.",
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/sso-domain-proof#what-a-proof-changes',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'fim', strategy: { fim_type: 'google' } },
      ],
      redirect_urls: [callback],
      supports_sso: true,
    },
    server: { federated: { google: { key: '<google-client-id>' } } },
    resources: {
      idp_connections: [
        {
          name: 'acme-okta',
          display_name: 'Okta',
          protocol: 'oidc',
          provider: 'oidc',
          enabled: true,
          modes: { broker: true },
          issuer: 'https://idp.acme.example',
          upstream_oidc: { client_id: '<okta-client-id>' },
        },
      ],
    },
    props: {
      PassflowProvider: { signInRequired: false },
      PassflowFlow: { pathPrefix: '/hosted', federatedDisplayMode: 'redirect', federatedLanding: 'login-page' },
    },
    url: `<server>/oidc/authorize?client_id=<app-id>&redirect_uri=${callback}&response_type=code&scope=openid&state=<state>`,
    account: 'the person has no account yet, and the company has proven that it owns the domain of their email',
  },
  mocksFrom: ['sso.helpers.ts', 'two-factor-parent.helpers.ts', 'company-login.spec.ts'],
  mocks: async (page, config) => {
    googleStarts = [];
    await mockHostedParent(page);
    landings = await serveOtherApp(page, callback);
    await page.route(
      (url) => url.pathname === '/auth/federated/start/google',
      (route) => {
        googleStarts.push(new URL(route.request().url()).searchParams.get('parent_challenge_id'));
        const back = `/hosted/signin?${refusal}`.replaceAll('&', '&amp;');
        return route.fulfill({
          contentType: 'text/html',
          body: standInPage(`<h1>Google sign-in (simulated)</h1><a href="${appOrigin}${back}">Continue</a>`),
        });
      },
    );
    starts = await ssoStart(page, 'Okta', () => returned);
    await installDiscovery(page);
    await serveApp(page, config.app, { sso: { enabled: true, only: false, connections: [] } });
  },
  steps: [
    {
      title: 'Open the sign-in page for the request',
      run: async (page) => {
        await page.goto(`/hosted/signin?${new URLSearchParams(request)}`);
        await expect(page.getByRole('button', { name: /google/i })).toBeEnabled();
      },
    },
    {
      title: 'Continue with Google',
      run: async (page) => {
        await page.getByRole('button', { name: /google/i }).click();
        await expect(page.getByRole('heading', { name: 'Google sign-in (simulated)' })).toBeVisible();
        expect(googleStarts).toEqual([parent]);
      },
    },
    {
      title: 'Come back refused',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expect(page.getByText(companyRequiredText, { exact: true })).toBeVisible();
        await expect(companyLoginButton(page)).toBeEnabled();
        expect(starts).toEqual([]);
        expect(landings).toEqual([]);
      },
    },
    {
      title: 'Choose the company login',
      run: async (page) => {
        await companyLoginButton(page).click();
        await expect(page.getByRole('heading', { name: 'Okta sign-in (simulated)' })).toBeVisible();
        expect(starts).toEqual([
          expect.objectContaining({ connection_id: companyConnection, parent_challenge_id: parent }),
        ]);
      },
    },
    {
      title: 'Return to the app',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expectAtOtherApp(page, returned);
        expect(landings).toHaveLength(1);
      },
    },
  ],
});
