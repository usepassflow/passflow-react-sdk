import {
  expectCookieRequests,
  expectNoTokenKept,
  HOSTED_SESSION_PROPS,
  HOSTED_SESSION_SERVER,
  hostedSession,
  PUSH_SERVER,
  serveApp,
  signInWithPassword,
  VAPID_KEY,
} from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { appOrigin } from '../../email-verification.helpers';
import { expectPrompt, failure, type HostedServer, infoPath, mount } from '../../hosted-page.helpers';
import { stubBrowser } from '../../push-runtime.helpers';

const approvalsPage = `${appOrigin}${mount}/push-enrolment`;
const sessionCookie = 'catalogue_session=synthetic';
let server: HostedServer;

catalogueEntry({
  id: 'hosted-session-return-page',
  title: 'Hosted session: sign in for another hosted page',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A signed-out person opens the hosted page for sign-in approvals. It sends them to the form with its own address in redirectto, and the sign-in opens it again. The hosted login goes to the form at once; this demo page shows a Sign in button first.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#approve-a-sign-in-on-another-browser',
  config: {
    app: { two_factor_settings: { policy: 'optional', enabled_methods: ['totp', 'push_webpush'] } },
    server: { login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>', scopes: ['openid'] } } },
    props: {
      ...HOSTED_SESSION_PROPS,
      PassflowProvider: { ...HOSTED_SESSION_PROPS.PassflowProvider, deviceKey: true },
      PushEnrolment: { serviceWorkerUrl: `/passflow-push-sw.js?approval=${mount}/push-approval` },
    },
    url: '<server>/web/push-enrolment',
    account: `<app-id> is the default login app of the server, the only app this page turns approvals on for; ${HOSTED_SESSION_SERVER}; ${PUSH_SERVER}`,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-account-push.spec.ts', 'push-runtime.helpers.ts'],
  mocks: async (page, config) => {
    await stubBrowser(page, 'supported');
    server = await hostedSession(page, config.app);
    // The sign-in sets the session cookie, and the session is read by that cookie alone.
    await page.route(
      (url) => url.pathname === '/auth/login',
      (route) => {
        server.state.account = 'new-person';
        return route.fulfill({
          headers: { 'set-cookie': `${sessionCookie}; Path=/; HttpOnly; SameSite=Lax` },
          json: { hosted_session: true, sign_in_method: 'password' },
        });
      },
    );
    await page.route(
      (url) => url.pathname === infoPath,
      async (route) => {
        const sent = (await route.request().headerValue('cookie')) ?? '';
        if (sent.includes(sessionCookie)) return route.fallback();
        return failure(route, 401, 'error.api.hosted_session.required', 'Sign in first.');
      },
    );
    await serveApp(page, config.app, { defaults: {}, push: { webpush_vapid_public_key: VAPID_KEY } });
  },
  steps: [
    {
      title: 'Open the approvals page signed out',
      run: async (page) => {
        await page.goto(approvalsPage);
        await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Sign-in approvals' })).toHaveCount(0);
      },
    },
    {
      title: 'Go to the form',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await expectPrompt(page);
        await expect(page).toHaveURL((url) => url.searchParams.get('redirectto') === approvalsPage);
      },
    },
    {
      title: 'Sign in and land on the approvals page',
      run: async (page) => {
        await signInWithPassword(page);
        await expect(page).toHaveURL(approvalsPage);
        await expect(page.getByRole('heading', { name: 'Sign-in approvals' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Turn on', exact: true })).toBeEnabled();
        expect(server.requests('/auth/login')).toHaveLength(1);
        expectCookieRequests(server, '/auth/login');
        await expectNoTokenKept(page);
      },
    },
  ],
});
