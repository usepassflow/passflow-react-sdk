import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { tokens } from '../../email-verification.helpers';
import { corsHeaders, factorPaths, onFactorPost } from '../../enrollment-contract.helpers';
import { fillCredentials } from '../../passwordless-approval.helpers';
import {
  assertProof,
  type BrowserCalls,
  challengePath,
  factorBoundary,
  mockRoute,
  signed,
  stubBrowser,
  sub,
} from '../../push-runtime.helpers';

const vapidKey = Buffer.from([4, ...Array.from({ length: 64 }, (_, i) => i + 1)]).toString('base64url');
const enrolmentPage = '/hosted-push/push-enrolment?appid=test_app_id';

// StrictMode can ask for a challenge twice, so the proof is checked against the last one issued.
let lastChallenge = '';
let enrolments: { body: Record<string, unknown>; challenge: string }[] = [];

catalogueEntry({
  id: 'hosted-push-enrolment',
  title: 'Hosted login: turn on sign-in approvals',
  surface: 'hosted',
  family: 'push',
  description:
    'The hosted page that turns on sign-in approvals. A signed-out user signs in with a second factor first, comes back to the page and turns approvals on in this browser.',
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
      PassflowProvider: { deviceKey: true, upgrade: true },
      PushEnrolment: {
        serviceWorkerUrl: '/web/passflow-push-sw.js?approval=/web/push-approval',
        serviceWorkerScope: '/web/',
      },
    },
    url: '<server>/web/push-enrolment?appid=<app-id>',
    account: 'has an authenticator app set up, so the sign-in asks for its code',
  },
  mocksFrom: ['push-runtime.helpers.ts', 'push-enrolment.spec.ts', 'enrollment-contract.helpers.ts'],
  mocks: async (page, config) => {
    lastChallenge = '';
    enrolments = [];
    await stubBrowser(page, 'supported');
    await factorBoundary(page);
    await onFactorPost(page, factorPaths.totp, (route) => route.fulfill({ headers: corsHeaders, json: tokens() }));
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
        await fillCredentials(page);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect(page).toHaveURL((url) => url.pathname === '/hosted-push/two-factor-verify');
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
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
        const calls = await page.evaluate(
          () => (window as unknown as { pushBrowserCalls: BrowserCalls }).pushBrowserCalls,
        );
        expect(calls.registered).toEqual(['/web/passflow-push-sw.js?approval=/web/push-approval']);
        expect(calls.scopes).toEqual(['/web/']);
        expect(enrolments).toHaveLength(1);
        const [enrolment] = enrolments;
        expect(enrolment?.body).toMatchObject({ subscription: sub, application_server_key: vapidKey });
        assertProof(enrolment?.body.proof, 'push_enrol', enrolment?.challenge ?? '');
      },
    },
  ],
});
