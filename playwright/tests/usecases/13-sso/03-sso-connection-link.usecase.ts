import { expect } from '../../../fixture';
import { answerPosts, serveApp, ssoStart } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { setupPasswordless } from '../../passwordless-approval.helpers';
import { api, appOrigin, expectAppAt, tokens, useGateApp } from '../../sign-in-gate.helpers';
import { linkTo, mockIssuer, okta } from '../../sso.helpers';

let starts: Record<string, string>[] = [];
let exchanges: unknown[] = [];

usecase({
  id: 'sso-connection-link',
  title: "SSO: a link to an app that starts a company's sign-in",
  surface: 'sdk',
  family: 'sso',
  description:
    'The server opens the app with `connection=` and `iss=` in the address. The app starts that SSO connection at once, with no form in between. After it comes the page of the link. On the address of the sign-in form `connection=` is enough.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#sign-in-through-an-sso-connection',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      pkce_enabled: true,
      redirect_urls: ['<app>/'],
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
          app_ids: ['<app-id>'],
        },
      ],
    },
    props: { PassflowProvider: { signInRequired: true } },
    url: '<app>/notes?id=7&connection=<connection-id>&iss=<issuer>',
    account: 'the connection may sign people in to this app',
  },
  mocksFrom: ['sso.helpers.ts', 'sign-in-gate.helpers.ts', 'sso-sign-in-form.spec.ts'],
  mocks: async (page, config) => {
    await useGateApp(page);
    await setupPasswordless(page);
    starts = await ssoStart(page, 'Okta', ({ redirect_url = '' }) => `${redirect_url}?code=sso-code&user_state=state`);
    exchanges = await answerPosts(page, '/auth/pkce_exchange', tokens());
    await mockIssuer(page, api);
    await serveApp(page, config.app, { public_client: true, sso: { enabled: true, only: false, connections: [] } });
  },
  steps: [
    {
      title: 'Open the link signed out',
      run: async (page) => {
        await page.goto(linkTo('/notes?id=7', api));
        await expect(page.getByRole('heading', { name: 'Okta sign-in (simulated)' })).toBeVisible();
        expect(starts).toEqual([expect.objectContaining({ connection_id: okta.id, redirect_url: `${appOrigin}/` })]);
      },
    },
    {
      title: 'Come back to the page of the link',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expectAppAt(page, '/notes?id=7');
        expect(exchanges).toHaveLength(1);
        expect(starts).toHaveLength(1);
      },
    },
  ],
});
