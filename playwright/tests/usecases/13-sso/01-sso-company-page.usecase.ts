import { expect } from '../../../fixture';
import {
  answerPosts,
  expectAtOtherApp,
  HOSTED_SESSION_PROPS,
  HOSTED_SESSION_SERVER,
  hostedSession,
  serveOtherApp,
  ssoStart,
} from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import type { HostedServer } from '../../hosted-page.helpers';
import { app, signedIn } from '../../sign-in-gate.helpers';
import { acme, companyAddress, companyLanding, connectionButton, loginPagePath, okta, openUrl, typedLogin } from '../../sso.helpers';

/** The app is on an origin of its own, and already holds its session. */
const startAddress = 'https://app.example.com/notes';
let server: HostedServer;
let starts: Record<string, string>[] = [];

usecase({
  id: 'sso-company-page',
  title: "Sign in on a company's login page",
  surface: 'hosted',
  family: 'sso',
  description:
    "A company's people have their own address of the hosted login. The page shows the company's name and one button, for the company's connection. After the identity provider the server opens the app.",
  summary:
    "The company's own address of the hosted login shows its name and one button, and after the identity provider the app opens.",
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/sso-company-login-page#what-people-see',
  config: {
    app: { supports_sso: true, initiate_login_uri: startAddress, origins: [new URL(startAddress).origin] },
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
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/sso/<connection-id>?appid=<app-id>',
    account: `${HOSTED_SESSION_SERVER}; the connection belongs to the company, and the app has a start address`,
  },
  mocksFrom: ['sso.helpers.ts', 'sso-login-page.spec.ts', 'hosted-page.helpers.ts', 'sign-in-gate.helpers.ts'],
  mocks: async (page, config) => {
    server = await hostedSession(page, config.app);
    await answerPosts(page, loginPagePath, acme);
    // The server signs the person in before it sends the browser back, so the address brings nothing.
    starts = await ssoStart(page, 'Okta', ({ redirect_url = '' }) => {
      server.state.account = 'new-person';
      return redirect_url;
    });
    // The server's own route: it opens the start address of the app.
    await page.route(openUrl, (route) =>
      route.fulfill({ contentType: 'text/html', body: `<script>location.replace('${startAddress}')</script>` }),
    );
    await signedIn(page, { origin: new URL(startAddress).origin });
    await serveOtherApp(page, startAddress, '/gate');
  },
  steps: [
    {
      title: "Open the company's page",
      run: async (page) => {
        await page.goto(companyAddress());
        await expect(page.getByRole('heading', { name: acme.company, exact: true })).toBeVisible();
        await expect(connectionButton(page)).toBeEnabled();
        await expect(page.locator(typedLogin)).toHaveCount(0);
      },
    },
    {
      title: 'Continue to the identity provider',
      run: async (page) => {
        await connectionButton(page).click();
        await expect(page.getByRole('heading', { name: 'Okta sign-in (simulated)' })).toBeVisible();
        expect(starts).toEqual([expect.objectContaining({ connection_id: okta.id, redirect_url: companyLanding })]);
      },
    },
    {
      title: 'Come back and get the app',
      run: async (page) => {
        await page.getByRole('link', { name: 'Continue' }).click();
        await expectAtOtherApp(page, startAddress);
        await expect(app(page)).toBeVisible();
        expect(server.visits()).toContain(openUrl);
        // The login page keeps no token. The app has its own.
        const { cookies, origins } = await page.context().storageState();
        const kept = origins.filter(({ origin }) => origin !== new URL(startAddress).origin);
        expect(JSON.stringify([cookies, kept])).not.toContain('eyJ');
      },
    },
  ],
});
