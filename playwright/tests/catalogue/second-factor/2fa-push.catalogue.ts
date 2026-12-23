import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { factorChallenge, factorPaths } from '../../enrollment-contract.helpers';
import { fillCredentials } from '../../passwordless-approval.helpers';
import { factorBoundary, mockRoute } from '../../push-runtime.helpers';

const vapidKey = Buffer.from([4, ...Array.from({ length: 64 }, (_, i) => i + 1)]).toString('base64url');
const answer = tokens();

// What the user does in their other browser, which this page only learns by asking for the status.
let approvedElsewhere = false;
let pendingPolls = 0;
let verified: unknown[] = [];

catalogueEntry({
  id: '2fa-push',
  title: 'Second factor: approve on another browser',
  surface: 'sdk',
  family: 'second-factor',
  description:
    'After the password, the page shows a number. The user opens the notification in another browser where approvals are on and types the number there. This page then finishes the sign-in.',
  docs: 'https://docs.usepassflow.com/guides/authentication/push-approval#what-the-user-sees-at-sign-in',
  config: {
    app: {
      two_factor_settings: {
        policy: 'required',
        enabled_methods: ['totp', 'push_webpush'],
        method_priority: ['push_webpush', 'totp'],
      },
    },
    props: { PassflowProvider: { deviceKey: true }, PassflowFlow: { pathPrefix: '/push' } },
    account: 'has an authenticator app and unused recovery codes, and turned sign-in approvals on in another browser',
  },
  mocksFrom: ['push-runtime.helpers.ts', 'two-factor-push.spec.ts', 'enrollment-contract.helpers.ts'],
  mocks: async (page, config) => {
    approvedElsewhere = false;
    pendingPolls = 0;
    verified = [];
    await factorBoundary(page);
    await mockRoute(page, factorPaths.challenge, 'POST', () => ({
      json: factorChallenge({
        challenge_id: 'push-row',
        method: 'push_webpush',
        suggested_method: 'push_webpush',
        alternative_methods: ['totp', 'recovery_codes'],
        number_match: '482190',
        expires_in_seconds: 118,
        account_hint: 'm***@example.com',
        device_trust_available: false,
      }),
    }));
    await mockRoute(page, '/v2/auth/2fa/push/status', 'POST', () => {
      if (!approvedElsewhere) pendingPolls += 1;
      return { json: { status: approvedElsewhere ? 'approved' : 'pending' } };
    });
    await mockRoute(page, factorPaths.passkey, 'POST', (request) => {
      verified.push(request.postDataJSON());
      return { json: answer };
    });
    await serveApp(page, config.app, { push: { webpush_vapid_public_key: vapidKey } });
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.clock.install();
        await page.goto('/push/signin');
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Sign in with email and password',
      run: async (page) => {
        await fillCredentials(page);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect(page).toHaveURL((url) => url.pathname === '/push/two-factor-verify');
        await expect(page.getByText('Approve the sign-in in your other browser')).toBeVisible();
        await expect(page.getByRole('img', { name: 'Number to enter: 4 8 2 1 9 0' })).toBeVisible();
      },
    },
    {
      title: 'Wait for the approval',
      run: async (page) => {
        await page.clock.runFor(2_100);
        await expect.poll(() => pendingPolls).toBeGreaterThan(0);
        await expect(page.getByText('Waiting for approval…')).toBeVisible();
        await expect(page.getByRole('timer')).toHaveText(/Expires in 1:\d\d/);
        expect(verified).toEqual([]);
      },
    },
    {
      title: 'Finish the sign-in after the other browser approves',
      run: async (page) => {
        approvedElsewhere = true;
        await page.clock.runFor(2_100);
        await expectSignedIn(page, answer);
        expect(verified).toMatchObject([{ challenge_id: 'push-row', method: 'push_webpush' }]);
      },
    },
  ],
});
