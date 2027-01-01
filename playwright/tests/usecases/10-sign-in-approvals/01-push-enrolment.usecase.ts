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
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { corsHeaders, factorPaths, onFactorPost } from '../../enrollment-contract.helpers';
import { assertProof, type BrowserCalls, factorBoundary, stubBrowser, sub } from '../../push-runtime.helpers';

const serviceWorkerUrl = '/passflow-push-sw.js?approval=/push/push-approval';
const session = tokens();

let enrolments: PushEnrolment[] = [];

usecase({
  id: 'push-enrolment',
  title: 'Turn on sign-in approvals in your app',
  surface: 'sdk',
  family: 'push',
  description:
    "The app's own page shows the sign-in approvals card. The signed-in user turns approvals on, and this browser can then approve sign-ins started in another one.",
  summary: "The signed-in user turns approvals on in the card on the app's own page.",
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
      PassflowProvider: { signInRequired: false, deviceKey: true },
      PassflowFlow: { pathPrefix: '/push' },
      PushEnrolment: { serviceWorkerUrl },
    },
    account: `signed in with an authenticator code in this browser, which gave the browser its device key; ${PUSH_SERVER}`,
  },
  mocksFrom: ['push-runtime.helpers.ts', 'push-enrolment.spec.ts', 'enrollment-contract.helpers.ts'],
  mocks: async (page, config) => {
    await stubBrowser(page, 'supported');
    await factorBoundary(page);
    await totpWithoutDeviceTrust(page);
    await onFactorPost(page, factorPaths.totp, (route) => route.fulfill({ headers: corsHeaders, json: session }));
    enrolments = await pushEnrolments(page);
    await serveApp(page, config.app, { push: { webpush_vapid_public_key: VAPID_KEY } });
  },
  steps: [
    {
      title: 'Prerequisite: this browser holds a device key',
      run: async (page) => {
        await page.goto('/push/signin');
        await signInWithPassword(page);
        await expect(page).toHaveURL((url) => url.pathname === '/push/two-factor-verify');
        const keyRegistered = page.waitForResponse(
          (response) => new URL(response.url()).pathname === '/user/device/key' && response.status() === 201,
        );
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await keyRegistered;
        await expectSignedIn(page, session);
      },
    },
    {
      title: 'Open the sign-in approvals card',
      run: async (page) => {
        await page.goto('/push/enrol');
        await expect(page.getByRole('heading', { name: 'Sign-in approvals' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Turn on', exact: true })).toBeEnabled();
        expect(enrolments).toEqual([]);
      },
    },
    {
      title: 'Turn on sign-in approvals',
      run: async (page) => {
        await page.getByRole('button', { name: 'Turn on', exact: true }).click();
        await expect(page.getByRole('status')).toContainText('Sign-in approvals are on in this browser.');
        const calls = await page.evaluate(() => (window as unknown as { pushBrowserCalls: BrowserCalls }).pushBrowserCalls);
        expect(calls.permission).toBe(1);
        expect(calls.registered).toEqual([serviceWorkerUrl]);
        expect(calls.subscriptions).toEqual([PUSH_SUBSCRIPTION]);
        expect(enrolments).toHaveLength(1);
        const [enrolment] = enrolments;
        expect(enrolment?.body).toMatchObject({ subscription: sub, application_server_key: VAPID_KEY });
        assertProof(enrolment?.body.proof, 'push_enrol', enrolment?.challenge ?? '');
      },
    },
  ],
});
