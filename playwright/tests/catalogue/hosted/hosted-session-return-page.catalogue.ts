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
import { address, expectPrompt, type HostedServer, mount } from '../../hosted-page.helpers';
import { stubBrowser } from '../../push-runtime.helpers';

const approvalsPage = `${mount}/push-enrolment`;
let server: HostedServer;

catalogueEntry({
  id: 'hosted-session-return-page',
  title: 'Hosted session: sign in for another hosted page',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A signed-out person opens a hosted page that needs an account, such as the one for sign-in approvals. It sends them to the form with its own address in redirectto, and the sign-in opens it again. Only pages of the hosted login can be named there.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#approve-a-sign-in-on-another-browser',
  config: {
    app: { two_factor_settings: { policy: 'optional', enabled_methods: ['totp', 'push_webpush'] } },
    props: {
      ...HOSTED_SESSION_PROPS,
      PassflowProvider: { ...HOSTED_SESSION_PROPS.PassflowProvider, deviceKey: true },
      PushEnrolment: { serviceWorkerUrl: `/passflow-push-sw.js?approval=${mount}/push-approval` },
    },
    url: '<server>/web/signin?appid=<app-id>&redirectto=/web/push-enrolment&prompt=login',
    account: `${HOSTED_SESSION_SERVER}; ${PUSH_SERVER}`,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-account-push.spec.ts', 'push-runtime.helpers.ts'],
  mocks: async (page, config) => {
    await stubBrowser(page, 'supported');
    server = await hostedSession(page, config.app);
    await serveApp(page, config.app, { defaults: {}, push: { webpush_vapid_public_key: VAPID_KEY } });
  },
  steps: [
    {
      title: 'Arrive at the form from the approvals page',
      run: async (page) => {
        await page.goto(address('/signin', { redirectto: approvalsPage, prompt: 'login' }));
        await expectPrompt(page);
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
