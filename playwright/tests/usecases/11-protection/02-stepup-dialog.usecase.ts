import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { jwt } from '../../email-verification.helpers';
import { mockRoute } from '../../push-runtime.helpers';
import { expectSignedInCard } from '../../screen-frame.helpers';
import { stubRegisteredMethods } from '../../upgrade-held-factors.helpers';

const appId = 'step-up-app';
const session = {
  access: jwt({ type: 'access', aud: [appId], scopes: ['openid'], acr: '1' }),
  refresh: jwt({ type: 'refresh', aud: [appId] }),
};
const raised = {
  access_token: jwt({ type: 'access', aud: [appId], scopes: ['openid'], acr: '2' }),
  refresh_token: jwt({ type: 'refresh', aud: [appId], acr: '2' }),
};

let apiCalls = 0;
let commits: unknown[] = [];

usecase({
  id: 'stepup-dialog',
  title: 'Step up for a sensitive action',
  surface: 'sdk',
  family: 'protection',
  description:
    "A signed-in user does something the app's API protects more strongly. The API asks for a second factor, the SDK opens its dialog, and after the code it raises the session and repeats the request.",
  summary: 'The API asks for a second factor, the SDK opens its dialog, and after the code the request runs again.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/step-up#step-3-turn-on-step-up-in-the-react-sdk',
  config: {
    props: {
      PassflowProvider: {
        signInRequired: false,
        appId: '<app-id>',
        backend: '/api',
        upgrade: { interceptFetch: true },
        parseQueryParams: false,
      },
      PassflowFlow: { pathPrefix: '/step-up/auth' },
    },
    account:
      'is signed in with one factor and has an authenticator app; the API answers 401 with WWW-Authenticate acr_values="2"',
  },
  mocksFrom: ['upgrade-held-factors.helpers.ts', 'upgrade-dialog-outcomes.spec.ts', 'upgrade-dialog-codes.spec.ts'],
  mocks: async (page, config) => {
    apiCalls = 0;
    commits = [];
    await stubRegisteredMethods(page);
    await mockRoute(page, '/api/protected', 'GET', () => {
      apiCalls += 1;
      // Refused until the session is raised, however often the page asks. The demo's fetch carries no token to check.
      if (commits.length > 0) return { json: {} };
      return {
        status: 401,
        json: {},
        headers: { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2"' },
      };
    });
    await mockRoute(page, '/auth/refresh', 'POST', (request) => {
      commits.push(request.postDataJSON());
      return { json: raised };
    });
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Prerequisite: the user is signed in to the app',
      run: async (page) => {
        await page.goto('/step-up');
        await page.evaluate(({ access, refresh }) => {
          localStorage.setItem('access', access);
          localStorage.setItem('refresh', refresh);
        }, session);
        await page.reload();
        await expectSignedInCard(page, page.getByRole('button', { name: 'Load protected', exact: true }));
      },
    },
    {
      title: 'Start the protected action',
      run: async (page) => {
        await page.getByRole('button', { name: 'Load protected', exact: true }).click();
        await expect(page.getByTestId('upgrade-dialog')).toBeVisible();
        await expect(page.getByTestId('upgrade-dialog-code')).toBeVisible();
        expect(apiCalls).toBe(1);
      },
    },
    {
      title: 'Type the authenticator code',
      run: async (page) => {
        await page.getByTestId('upgrade-dialog-code').fill('123456');
        await expect(page.getByTestId('upgrade-dialog-submit')).toBeEnabled();
        expect(commits).toEqual([]);
      },
    },
    {
      title: 'Confirm and see the action go through',
      run: async (page) => {
        await page.getByTestId('upgrade-dialog-submit').click();
        await expect(page.getByTestId('protected-result')).toHaveText('200');
        await expect(page.getByTestId('upgrade-dialog')).toHaveCount(0);
        expect(commits).toMatchObject([{ access: session.access, upgrade: { type: 'totp', assertion: { code: '123456' } } }]);
        expect(apiCalls).toBe(2);
        expect(await page.evaluate(() => localStorage.getItem('access'))).toBe(raised.access_token);
      },
    },
  ],
});
