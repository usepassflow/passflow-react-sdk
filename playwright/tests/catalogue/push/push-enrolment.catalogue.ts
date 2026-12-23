import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { corsHeaders, factorPaths, onFactorPost } from '../../enrollment-contract.helpers';
import {
  assertProof,
  type BrowserCalls,
  challengePath,
  factorBoundary,
  mockRoute,
  signed,
  startPushLogin,
  stubBrowser,
  sub,
} from '../../push-runtime.helpers';

const vapidKey = Buffer.from([4, ...Array.from({ length: 64 }, (_, i) => i + 1)]).toString('base64url');
const serviceWorkerUrl = '/passflow-push-sw.js?approval=/push/push-approval';
const session = tokens();

// StrictMode can ask for a challenge twice, so the proof is checked against the last one issued.
let lastChallenge = '';
let enrolments: { body: Record<string, unknown>; challenge: string }[] = [];

catalogueEntry({
  id: 'push-enrolment',
  title: 'Turn on sign-in approvals for this browser',
  surface: 'sdk',
  family: 'push',
  description:
    "The app's own page shows the sign-in approvals card. The signed-in user turns approvals on, and this browser can then approve sign-ins started in another one.",
  docs: 'https://docs.usepassflow.com/guides/authentication/push-approval#step-3-let-a-user-turn-approvals-on',
  config: {
    app: {
      two_factor_settings: {
        policy: 'optional',
        enabled_methods: ['totp', 'push_webpush'],
        push_settings: { webpush_enabled: true, webpush_vapid_public_key: '<vapid-public-key>' },
      },
    },
    props: {
      PassflowProvider: { deviceKey: true },
      PassflowFlow: { pathPrefix: '/push' },
      PushEnrolment: { serviceWorkerUrl },
    },
    account: 'signed in with an authenticator code in this browser, which gave the browser its device key',
  },
  mocksFrom: ['push-runtime.helpers.ts', 'push-enrolment.spec.ts', 'enrollment-contract.helpers.ts'],
  mocks: async (page, config) => {
    lastChallenge = '';
    enrolments = [];
    await stubBrowser(page, 'supported');
    await factorBoundary(page);
    await onFactorPost(page, factorPaths.totp, (route) => route.fulfill({ headers: corsHeaders, json: session }));
    await mockRoute(page, challengePath, 'POST', (_request, index) => {
      lastChallenge = `challenge-${index}`;
      return { json: { challenge: lastChallenge } };
    });
    await mockRoute(page, '/user/device/push', 'PUT', (request) => {
      enrolments.push({ body: signed(request), challenge: lastChallenge });
      return { status: 204 };
    });
    await serveApp(page, config.app, { push: { webpush_vapid_public_key: vapidKey } });
  },
  steps: [
    {
      title: 'Prerequisite: this browser holds a device key',
      run: async (page) => {
        await startPushLogin(page);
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
        expect(enrolments).toHaveLength(1);
        const [enrolment] = enrolments;
        expect(enrolment?.body).toMatchObject({ subscription: sub, application_server_key: vapidKey });
        assertProof(enrolment?.body.proof, 'push_enrol', enrolment?.challenge ?? '');
      },
    },
  ],
});
