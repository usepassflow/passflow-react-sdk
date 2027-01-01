import { expect } from '../../../fixture';
import { expectHostedLanding, serveApp, ssoStart } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin } from '../../email-verification.helpers';
import { installDiscovery, installServerKeys, NEVER_STORED, signedTokens } from '../../hosted-landing.helpers';
import { companyConnection, companyLoginButton, companyOfferText, mockCompanyLogin } from '../../sso.helpers';

const hostedSignIn = `${appOrigin}/hosted/signin`;
const email = 'ann@acme.example';
let asks: unknown[] = [];
let starts: Record<string, string>[] = [];

usecase({
  id: 'sso-company-email',
  title: 'Sign in with a company email',
  surface: 'hosted',
  family: 'sso',
  description:
    "A person types an email on the sign-in form. The email's domain belongs to a company with a login of its own, so the form offers it. The company's login gets the email, and the person does not type it twice.",
  summary:
    "The user types an email in a domain that a company proved, the form offers the company's login, and the user does not type the email again.",
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#sign-in-through-an-sso-connection',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      pkce_enabled: false,
      redirect_urls: ['<hosted sign-in page>'],
      supports_sso: true,
    },
    server: {
      login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>', redirect: '<hosted sign-in page>' } },
    },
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
    url: '<hosted sign-in page>?state=<state>',
    account: 'the connection belongs to the company, which has proven that it owns the domain of the email',
  },
  mocksFrom: ['sso.helpers.ts', 'hosted-landing.helpers.ts', 'company-login.spec.ts'],
  mocks: async (page, config) => {
    await installServerKeys(page);
    starts = await ssoStart(page, 'Okta', ({ redirect_url, state = '' }) => {
      const tokens = new URLSearchParams({ ...signedTokens(), state });
      return `${redirect_url || hostedSignIn}?user_state=${NEVER_STORED}#${tokens}`;
    });
    asks = await mockCompanyLogin(page, 'possible');
    await installDiscovery(page);
    await serveApp(page, config.app, {
      defaults: { redirect: hostedSignIn },
      sso: { enabled: true, only: false, connections: [] },
    });
  },
  steps: [
    {
      title: 'Open the sign-in page',
      run: async (page) => {
        await page.goto('/hosted/signin?state=usecase-state');
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Type the email and press Sign In',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill(email);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect(page.getByText(companyOfferText, { exact: true })).toBeVisible();
        await expect(companyLoginButton(page)).toBeEnabled();
        expect(asks).toEqual([{ email }]);
        expect(starts).toEqual([]);
      },
    },
    {
      title: 'Choose the company login',
      run: async (page) => {
        await companyLoginButton(page).click();
        await expect(page.getByRole('heading', { name: 'Okta sign-in (simulated)' })).toBeVisible();
        expect(starts).toEqual([
          expect.objectContaining({ connection_id: companyConnection, login_hint: email, state: 'usecase-state' }),
        ]);
      },
    },
    {
      title: 'Come back signed in',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expectHostedLanding(page);
      },
    },
  ],
});
