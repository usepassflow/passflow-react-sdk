import { expect } from '../../../fixture';
import { serveApp, serveOtherApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { installEnrollmentBoundary } from '../../enrollment-contract.helpers';
import { installDiscovery } from '../../hosted-landing.helpers';
import { callback, mockHostedParent, parent } from '../../two-factor-parent.helpers';

const issuer = 'https://auth.example.com';
let landings: Awaited<ReturnType<typeof serveOtherApp>> = [];

usecase({
  id: 'hosted-oidc-request-expired',
  title: 'A sign-in request that expired',
  surface: 'hosted',
  family: 'hosted',
  description:
    'An app starts an OpenID Connect sign-in, and the user opens or reloads the hosted login after the request expired. The page says so and has one button back to the app, which gets login_required with its state and can start a new sign-in.',
  summary: 'The page says the request expired and has one button that takes the user back to the app.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/login-page#how-it-works',
  config: {
    app: {
      redirect_urls: [callback],
      oidc_settings: { first_party: true },
    },
    url: `<server>/oidc/authorize?client_id=<app-id>&redirect_uri=${callback}&response_type=code&scope=openid&state=<state>&code_challenge=<generated-challenge>&code_challenge_method=S256`,
    account: 'any; the sign-in page stays open for more than ten minutes, or its address is opened again later',
  },
  mocksFrom: [
    'two-factor-parent.helpers.ts',
    'hosted-landing.helpers.ts',
    'enrollment-contract.helpers.ts',
    'request-over.spec.ts',
  ],
  mocks: async (page, config) => {
    await installEnrollmentBoundary(page);
    await mockHostedParent(page);
    // Nobody is signed in there: the app shows its PassflowFlow, which reads the error in the address.
    landings = await serveOtherApp(page, callback, '/');
    await page.route(
      (url) => url.pathname === `/oidc/requests/${parent}`,
      (route) =>
        route.fulfill({
          status: 400,
          json: {
            id: 'error.auth.flow.parent.expired',
            error: 'invalid_request',
            error_description: 'The sign-in request has expired',
            redirect_uri: callback,
            state: 'rp-state',
            response_mode: 'query',
            issuer,
            app_name: 'Acme Portal',
          },
        }),
    );
    await installDiscovery(page);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in page after the request expired',
      run: async (page) => {
        await page.goto(`/hosted/signin?parent_challenge_id=${parent}`);
        await expect(
          page.getByText('This sign-in request has expired. Go back to the service to sign in.', { exact: true }),
        ).toBeVisible();
        await expect(page.getByRole('textbox')).toHaveCount(0);
        expect(landings).toEqual([]);
      },
    },
    {
      title: 'Return to the app',
      run: async (page) => {
        await page.getByRole('button', { name: 'Return to Acme Portal', exact: true }).click();
        await expect(page).toHaveURL((url) => url.origin + url.pathname === callback);
        await expect(page.getByRole('heading', { name: 'Something went wrong', level: 1 })).toBeVisible();
        await expect(page.getByRole('alert')).toContainText("We couldn't continue this authentication request.");
        expect(landings.map((landing) => landing.method())).toEqual(['GET']);
        expect(page.url()).toBe(landings[0]?.url());
        expect(Object.fromEntries(new URL(landings[0]?.url() ?? '').searchParams)).toEqual({
          error: 'login_required',
          error_description: 'user is not authenticated',
          state: 'rp-state',
          iss: issuer,
        });
      },
    },
  ],
});
