import { expect } from '../../../fixture';
import {
  PUSH_SERVER,
  type PushEnrolment,
  pushEnrolments,
  serveApp,
  signInWithPassword,
  totpWithoutDeviceTrust,
} from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { tokens } from '../../email-verification.helpers';
import { corsHeaders, factorPaths, onFactorPost } from '../../enrollment-contract.helpers';
import {
  browser,
  devices,
  endpoint,
  on,
  otherPerson,
  subscribedKey,
  turnOn,
  vapid,
  warning,
} from '../../push-enrolment.helpers';
import { assertProof, factorBoundary, mockRoute } from '../../push-runtime.helpers';

const enrolmentPage = '/hosted-push/push-enrolment?appid=test_app_id';

let enrolments: PushEnrolment[] = [];
let unsubscribed: string[] = [];
let otherSubscription: string | null = null;

usecase({
  id: 'hosted-push-enrolment-other-app',
  title: 'Turn on approvals in a browser another app set up',
  surface: 'hosted',
  family: 'push',
  description:
    'Someone turned approvals on in this browser through another app of the same login page. The card warns that turning them on here stops approvals for anyone else who uses the browser, and the user goes on.',
  summary: 'The card warns that turning approvals on here stops them for anyone else on this browser.',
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
    account: `has an authenticator app set up, and approvals on in another browser only; someone else turned approvals on in this browser through another app; ${PUSH_SERVER}`,
  },
  mocksFrom: ['push-enrolment.helpers.ts', 'push-ownership.spec.ts', 'push-runtime.helpers.ts'],
  mocks: async (page, config) => {
    otherSubscription = null;
    unsubscribed = await browser(page, 'foreign', () => {});
    await factorBoundary(page);
    await totpWithoutDeviceTrust(page);
    await onFactorPost(page, factorPaths.totp, (route) => route.fulfill({ headers: corsHeaders, json: tokens() }));
    await mockRoute(page, devices, 'GET', () => otherPerson);
    enrolments = await pushEnrolments(page);
    await serveApp(page, config.app, { push: { webpush_vapid_public_key: vapid } });
  },
  steps: [
    {
      title: 'Prerequisite: sign in up to the second factor',
      run: async (page) => {
        await page.goto(enrolmentPage);
        await signInWithPassword(page);
        await expect(page).toHaveURL((url) => url.pathname === '/hosted-push/two-factor-verify');
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Type the authenticator code and read the warning on the card',
      run: async (page) => {
        const keyRegistered = page.waitForResponse(
          (response) => new URL(response.url()).pathname === '/user/device/key' && response.status() === 201,
        );
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await keyRegistered;
        await expect(page).toHaveURL((url) => url.pathname === '/hosted-push/push-enrolment');
        await expect(page.getByText(warning, { exact: true })).toBeVisible();
        await expect(turnOn(page)).toBeEnabled();
        otherSubscription = await endpoint(page);
        expect(otherSubscription).not.toBeNull();
        expect(unsubscribed).toEqual([]);
        expect(enrolments).toEqual([]);
      },
    },
    {
      title: 'Turn on sign-in approvals anyway',
      run: async (page) => {
        await turnOn(page).click();
        await expect(page.getByRole('status')).toContainText(on);
        await expect(page.getByText(warning, { exact: true })).toHaveCount(0);
        expect(unsubscribed).toEqual([otherSubscription]);
        expect(await subscribedKey(page)).toBe(vapid);
        expect(enrolments).toHaveLength(1);
        const [enrolment] = enrolments;
        expect(enrolment?.body).toMatchObject({
          subscription: { endpoint: await endpoint(page) },
          application_server_key: vapid,
        });
        assertProof(enrolment?.body.proof, 'push_enrol', enrolment?.challenge ?? '');
      },
    },
  ],
});
