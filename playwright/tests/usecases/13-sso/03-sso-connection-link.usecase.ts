import { expect } from '../../../fixture';
import { serveApp, ssoStart } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { setupPasswordless } from '../../passwordless-approval.helpers';
import { mockSignInRequests } from '../../server-screens.helpers';
import { api, expectAppAt, useGateApp } from '../../sign-in-gate.helpers';
import { linkTo, mockIssuer } from '../../sso.helpers';

let server: Awaited<ReturnType<typeof mockSignInRequests>>;
let starts: Record<string, string>[] = [];

usecase({
  id: 'sso-connection-link',
  title: "Open the app after the company's sign-in",
  surface: 'sdk',
  family: 'sso',
  description:
    "After a sign-in on a company's page the server opens the app with `connection=` and `iss=` in the address. The app asks the server, which knows the person already: no form and no second code. `connection=` alone, on the address of the sign-in form, starts SSO instead.",
  summary:
    "The app starts its usual sign-in, and Passflow answers from the session the company's page made, with no form and no second code.",
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/sso-company-login-page#open-your-app-after-the-sign-in',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      pkce_enabled: true,
      redirect_urls: ['<app>/'],
      supports_sso: true,
      initiate_login_uri: '<app>/notes?id=7',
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
    props: { PassflowProvider: { signInRequired: true } },
    url: '<app>/notes?id=7&connection=<connection-id>&iss=<issuer>',
    account: "the person has just signed in on the company's page of the hosted login",
  },
  mocksFrom: ['sso.helpers.ts', 'sign-in-gate.helpers.ts', 'server-screens.helpers.ts', 'sso-sign-in-form.spec.ts'],
  mocks: async (page, config) => {
    await useGateApp(page);
    await setupPasswordless(page);
    starts = await ssoStart(page, 'Okta', ({ redirect_url = '' }) => `${redirect_url}?code=sso-code&user_state=state`);
    server = await mockSignInRequests(page, { hasSession: true });
    await mockIssuer(page, api);
    await serveApp(page, config.app, { public_client: true, sso: { enabled: true, only: false, connections: [] } });
  },
  steps: [
    {
      title: "Get the app after the company's sign-in",
      run: async (page) => {
        await page.goto(linkTo('/notes?id=7', api));
        await expectAppAt(page, '/notes?id=7');
        expect(server.starts.map((start) => start.searchParams.has('connection'))).toEqual([false]);
        expect(starts).toEqual([]);
      },
    },
  ],
});
