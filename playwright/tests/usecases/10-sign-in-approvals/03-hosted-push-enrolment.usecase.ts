import { expect } from '../../../fixture';
import {
  PUSH_SERVER,
  PUSH_SUBSCRIPTION,
  type PushEnrolment,
  pushEnrolments,
  serveApp,
  signInWithPassword,
  totpWithoutDeviceTrust,
  VAPID_KEY,
} from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { tokens } from '../../email-verification.helpers';
import { corsHeaders, factorPaths, onFactorPost } from '../../enrollment-contract.helpers';
import { assertProof, type BrowserCalls, factorBoundary, stubBrowser, sub } from '../../push-runtime.helpers';

const enrolmentPage = '/hosted-push/push-enrolment?appid=test_app_id';

let enrolments: PushEnrolment[] = [];

usecase({
  id: 'hosted-push-enrolment',
  title: 'Turn on sign-in approvals on the hosted login',
  surface: 'hosted',
  family: 'push',
  description:
    'The hosted page that turns on sign-in approvals. A signed-out user signs in with a second factor first, comes back to the page and turns approvals on in this browser.',
  summary: 'A signed-out user signs in with a second factor first, then turns approvals on in this browser.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/push-approval#step-3-add-the-page-that-turns-approvals-on',
  config: {
    app: {
      two_factor_settings: {
        policy: 'optional',
        enabled_methods: ['totp', 'push_webpush'],
      },
    },
    props: {
      PassflowProvider: { signInRequired: false, deviceKey: true, upgrade: true },
      PushEnrolment: {
        serviceWorkerUrl: '/web/passflow-push-sw.js?approval=/web/push-approval',
        serviceWorkerScope: '/web/',
      },
    },
    url: '<server>/web/push-enrolment?appid=<app-id>',
    account: `has an authenticator app set up, so the sign-in asks for its code; ${PUSH_SERVER}`,
  },
  mocksFrom: ['push-runtime.helpers.ts', 'push-enrolment.spec.ts', 'enrollment-contract.helpers.ts'],
  mocks: async (page, config) => {
    await stubBrowser(page, 'supported');
    await factorBoundary(page);
    await totpWithoutDeviceTrust(page);
    await onFactorPost(page, factorPaths.totp, (route) => route.fulfill({ headers: corsHeaders, json: tokens() }));
    enrolments = await pushEnrolments(page);
    await serveApp(page, config.app, { push: { webpush_vapid_public_key: VAPID_KEY } });
  },
  steps: [
    {
      title: 'Open the page signed out',
      run: async (page) => {
        await page.goto(enrolmentPage);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
        const url = new URL(page.url());
        expect(url.pathname).toBe('/hosted-push/signin');
        expect(url.searchParams.get('redirectto')).toBe(enrolmentPage);
      },
    },
    {
      title: 'Sign in with email and password',
      run: async (page) => {
        await signInWithPassword(page);
        await expect(page).toHaveURL((url) => url.pathname === '/hosted-push/two-factor-verify');
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        await expect(page.getByRole('switch', { name: 'Trust this device' })).toHaveCount(0);
      },
    },
    {
      title: 'Type the authenticator code and come back',
      run: async (page) => {
        const keyRegistered = page.waitForResponse(
          (response) => new URL(response.url()).pathname === '/user/device/key' && response.status() === 201,
        );
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await keyRegistered;
        await expect(page).toHaveURL((url) => url.pathname === '/hosted-push/push-enrolment');
        await expect(page.getByRole('button', { name: 'Turn on', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Turn on sign-in approvals',
      run: async (page) => {
        await page.getByRole('button', { name: 'Turn on', exact: true }).click();
        await expect(page.getByRole('status')).toContainText('Sign-in approvals are on in this browser.');
        const calls = await page.evaluate(() => (window as unknown as { pushBrowserCalls: BrowserCalls }).pushBrowserCalls);
        expect(calls.registered).toEqual(['/web/passflow-push-sw.js?approval=/web/push-approval']);
        expect(calls.scopes).toEqual(['/web/']);
        expect(calls.subscriptions).toEqual([PUSH_SUBSCRIPTION]);
        expect(enrolments).toHaveLength(1);
        const [enrolment] = enrolments;
        expect(enrolment?.body).toMatchObject({ subscription: sub, application_server_key: VAPID_KEY });
        assertProof(enrolment?.body.proof, 'push_enrol', enrolment?.challenge ?? '');
      },
    },
  ],
});
