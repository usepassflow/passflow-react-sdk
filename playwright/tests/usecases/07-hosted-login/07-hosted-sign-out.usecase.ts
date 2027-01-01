import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { appOrigin, password, tokens } from '../../email-verification.helpers';
import { SIGNED_IN } from '../../hosted-landing.helpers';

const appId = 'test_app_id';
const signInPage = `${appOrigin}/web/signin`;
const answer = tokens();
const issued = [answer.access_token, answer.refresh_token, answer.id_token];
let confirmations: Record<string, string>[] = [];
let revocations: unknown[] = [];

usecase({
  id: 'hosted-sign-out',
  title: 'Sign out on the hosted login',
  surface: 'hosted',
  family: 'hosted',
  description:
    'An app sends the user to the hosted sign-out page, which names the app and the account. The user confirms, the session ends, the stored tokens are deleted, and the browser goes to the address the app named, here its own sign-in page.',
  summary: 'The sign-out page names the app and the account, and after the user confirms, the session ends.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/sign-out#end-the-hosted-session',
  config: {
    app: { redirect_urls: ['<app sign-in page>'], oidc_settings: { first_party: true } },
    props: { PassflowProvider: { signInRequired: false }, SignOutFlow: { passflow: "<the page's own Passflow client>" } },
    url: '<server>/oidc/end_session?client_id=<app-id>&post_logout_redirect_uri=<app sign-in page>&state=<state>',
  },
  // The page's own requests have no runtime spec: their shapes are the hook's (src/hooks/use-sign-out.ts).
  mocksFrom: ['email-verification.helpers.ts', 'hosted-landing.helpers.ts'],
  mocks: async (page, config) => {
    confirmations = [];
    revocations = [];
    await page.route(
      (url) => url.pathname === '/auth/login',
      (route) => route.fulfill({ json: answer }),
    );
    await page.route(
      (url) => url.pathname === '/oidc/end_session/info',
      (route) =>
        route.fulfill({
          json: { csrf_token: 'sign-out-csrf', app_id: appId, app_name: 'Acme Portal', account: 'mailbox@example.com' },
        }),
    );
    await page.route(
      (url) => url.pathname === '/oidc/end_session',
      (route) => {
        const form = Object.fromEntries(new URLSearchParams(route.request().postData() ?? ''));
        confirmations.push(form);
        return route.fulfill({ json: { redirect_url: `${signInPage}?state=${form.state}` } });
      },
    );
    await page.route(
      (url) => url.pathname === '/user/logout',
      (route) => {
        revocations.push(route.request().postDataJSON());
        return route.fulfill({ json: {} });
      },
    );
    await serveApp(page, config.app, { defaults: {} });
  },
  steps: [
    {
      title: 'Prerequisite: sign in on the hosted login',
      run: async (page) => {
        await page.goto(`/hosted/signin?appid=${appId}`);
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect(page.getByRole('heading', { name: SIGNED_IN })).toBeVisible();
        expect(await page.evaluate(() => localStorage.getItem('access'))).toBe(answer.access_token);
        const stored = await page.evaluate(() => JSON.stringify(localStorage));
        expect(
          issued.filter((token) => !stored.includes(token)),
          'issued tokens that are not stored',
        ).toEqual([]);
      },
    },
    {
      title: 'Open the sign-out page',
      run: async (page) => {
        const query = new URLSearchParams({
          app_id: appId,
          client_id: appId,
          post_logout_redirect_uri: signInPage,
          state: 'usecase-state',
        });
        await page.goto(`/web/signout?${query}`);
        await expect(page.getByRole('heading', { name: 'Sign out of Acme Portal?' })).toBeVisible();
        await expect(page.getByText('Signed in as mailbox@example.com')).toBeVisible();
        expect(confirmations).toEqual([]);
      },
    },
    {
      title: 'Confirm the sign-out',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Sign In to your account' })).toBeVisible();
        expect(page.url()).toBe(`${signInPage}?state=usecase-state`);
        expect(confirmations).toEqual([
          {
            confirm: '1',
            csrf_token: 'sign-out-csrf',
            client_id: appId,
            post_logout_redirect_uri: signInPage,
            state: 'usecase-state',
          },
        ]);
        expect(revocations).toEqual([{ refresh_token: answer.refresh_token, post_logout_redirect_uri: signInPage }]);
        const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
        expect(
          issued.filter((token) => stored.includes(token)),
          'tokens left after the sign-out',
        ).toEqual([]);
      },
    },
  ],
});
