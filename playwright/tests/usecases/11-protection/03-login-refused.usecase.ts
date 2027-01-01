import { expect } from '../../../fixture';
import { serveApp, signInWithPassword } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { apiOrigin, errorBody } from '../../email-verification.helpers';
import { waitForRequestsSoFar } from '../../network.helpers';
import { mockRoute } from '../../push-runtime.helpers';

const path = '/auth/login';
const explanation = 'Ask your team to add you to this app.';
let logins: Awaited<ReturnType<typeof mockRoute>>;

// REQ-1 REQ-14
usecase({
  id: 'login-refused',
  title: 'Sign in to an app that refuses access',
  surface: 'sdk',
  family: 'protection',
  description: 'The person enters their email and password, but the app does not allow their account.',
  summary: "The app's explanation appears on the sign-in form.",
  hiddenFromDocs: true,
  docs: 'https://docs.usepassflow.com/guides/authentication/password#how-it-works',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      login_gate: { refusal_text: explanation },
    },
    props: { PassflowFlow: { pathPrefix: '/web' } },
    account: "is not allowed by the app's login gate",
  },
  mocksFrom: ['login-refusals.spec.ts', 'push-runtime.helpers.ts'],
  mocks: async (page, config) => {
    logins = await mockRoute(page, path, 'POST', () => ({
      status: 403,
      json: errorBody('error.api.login_gate.refused', explanation, 403, path),
    }));
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Sign in and see why access was refused',
      run: async (page) => {
        await signInWithPassword(page);
        await expect(page.getByRole('alert')).toHaveText(explanation);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeEnabled();
        await waitForRequestsSoFar(page, apiOrigin);
        expect(logins).toHaveLength(1);
      },
    },
  ],
});
