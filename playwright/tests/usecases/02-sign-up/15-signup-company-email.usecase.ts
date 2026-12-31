import { expect } from '../../../fixture';
import { answerPosts, expectSignedInPage, serveApp, ssoStart } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { errorBody, password, successUrl } from '../../email-verification.helpers';
import { signedTokens } from '../../hosted-landing.helpers';
import { companyConnection, companyLoginButton, companyRequired, companyRequiredText } from '../../sso.helpers';

const email = 'ann@acme.example';
let registrations: unknown[] = [];
let starts: Record<string, string>[] = [];

usecase({
  id: 'signup-company-email',
  title: 'Sign up with a company email',
  surface: 'sdk',
  family: 'sign-up',
  description:
    "The email's domain belongs to a company with a login of its own, so the server makes a new account only through that login. The sign-up form says so and has a button for it, and the account is made there.",
  summary:
    "The email is in a domain that a company proved, so the sign-up form offers the company's login instead of a password, and the account is made there.",
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/sso-domain-proof#what-a-proof-changes',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
      supports_sso: true,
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
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    account: 'the person has no account yet, and the company has proven that it owns the domain of the email',
  },
  mocksFrom: ['sso.helpers.ts', 'email-verification.helpers.ts', 'company-login.spec.ts'],
  mocks: async (page, config) => {
    const { error } = errorBody(companyRequired, 'Log in through your company.', 403, '/auth/register');
    registrations = await answerPosts(page, '/auth/register', { error: { ...error, connection_id: companyConnection } }, 403);
    starts = await ssoStart(page, 'Okta', () => `${successUrl}#${new URLSearchParams(signedTokens())}`);
    await serveApp(page, config.app, { sso: { enabled: true, only: false, connections: [] } });
  },
  steps: [
    {
      title: 'Open the sign-up form',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
      },
    },
    {
      title: 'Sign up and get refused',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill(email);
        await page.getByLabel('Password', { exact: true }).fill(password);
        await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
        await expect(page.getByText(companyRequiredText, { exact: true })).toBeVisible();
        await expect(companyLoginButton(page)).toBeEnabled();
        expect(registrations).toEqual([expect.objectContaining({ user: expect.objectContaining({ email, password }) })]);
        expect(starts).toEqual([]);
      },
    },
    {
      title: 'Choose the company login',
      run: async (page) => {
        await companyLoginButton(page).click();
        await expect(page.getByRole('heading', { name: 'Okta sign-in (simulated)' })).toBeVisible();
        expect(starts).toEqual([expect.objectContaining({ connection_id: companyConnection, login_hint: email })]);
      },
    },
    {
      title: 'Come back signed in',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expectSignedInPage(page);
      },
    },
  ],
});
