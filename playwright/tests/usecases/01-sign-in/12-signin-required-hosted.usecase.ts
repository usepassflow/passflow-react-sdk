import { expect } from '../../../fixture';
import { answerPosts, serveApp, standInPage } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { jwt, tokens } from '../../email-verification.helpers';
import { api, appOrigin, expectAppAt, gateAppId, useGateApp } from '../../sign-in-gate.helpers';

let starts: URL[] = [];

usecase({
  id: 'signin-required-hosted',
  title: 'A page that needs a sign-in, with the hosted login',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The server has every sign-in screen on the hosted login. A signed-out user opens a page deep in it and is sent to the hosted sign-in page. It sends the user back to the app, which shows the page they asked for. After a refused sign-in the user can try again.',
  summary:
    'A signed-out user opens a page deep in the app. The first sign-in on the hosted login is refused, the second one works, and the user lands on that page.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/password#how-it-works',
  config: {
    app: { pkce_enabled: true, public_client: true, redirect_urls: ['<app>/'], screens: { hosted_login: true } },
    props: { PassflowProvider: { signInRequired: true } },
    url: '<app>/notes?id=7#comments',
  },
  mocksFrom: ['sign-in-gate-hosted.spec.ts', 'sign-in-gate.helpers.ts'],
  mocks: async (page, config) => {
    starts = [];
    await useGateApp(page, { screens: null });
    await page.route(`${api}/oidc/authorize**`, (route) => {
      starts.push(new URL(route.request().url()));
      return route.fulfill({ contentType: 'text/html', body: standInPage('<h1>Hosted sign-in (simulated)</h1>') });
    });
    await page.route(`${api}/oidc/token`, (route) =>
      route.fulfill({
        json: {
          ...tokens(),
          id_token: jwt({
            type: 'id_token',
            aud: [gateAppId],
            email: 'mailbox@example.com',
            nonce: starts.at(-1)?.searchParams.get('nonce'),
          }),
        },
      }),
    );
    await answerPosts(page, '/user/logout', { status: 'ok' });
    await serveApp(page, config.app, { public_client: true });
  },
  steps: [
    {
      title: 'Open a page of the app signed out',
      run: async (page) => {
        await page.goto('/notes?id=7#comments');
        await expect(page.getByRole('heading', { name: 'Hosted sign-in (simulated)' })).toBeVisible();
        expect(starts.map((start) => start.searchParams.get('redirect_uri'))).toEqual([`${appOrigin}/`]);
      },
    },
    {
      title: 'Come back refused',
      run: async (page) => {
        await page.goto(`/?error=access_denied&state=${starts[0]?.searchParams.get('state')}`);
        await expect(page.getByRole('heading', { name: 'We could not sign you in' })).toBeVisible();
      },
    },
    {
      title: 'Sign in again and get the page',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign in again', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Hosted sign-in (simulated)' })).toBeVisible();
        expect(starts).toHaveLength(2);
        await page.goto(`/?code=hosted-code&state=${starts[1]?.searchParams.get('state')}`);
        await expectAppAt(page, '/notes?id=7#comments');
      },
    },
  ],
});
