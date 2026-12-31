import { expect } from '../../../fixture';
import { PUSH_SERVER, serveApp, signInWithPassword, totpWithoutDeviceTrust } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { corsHeaders, factorPaths, onFactorPost } from '../../enrollment-contract.helpers';
import { info } from '../../passwordless-approval.helpers';
import { assertProof, factorBoundary, mockRoute, proofHash, signed } from '../../push-runtime.helpers';

const challengeId = 'approval-row';
const shownNumber = '004812';
const session = tokens();

let decisions: { body: Record<string, unknown>; authorization?: string }[] = [];

usecase({
  id: 'push-approval-page',
  title: 'Approve a sign-in from the approval page',
  surface: 'sdk',
  family: 'push',
  description:
    'The user signs in on another browser and opens the notification here. The page shows where the sign-in comes from; the user types the number from the other screen and approves, without being signed in here.',
  summary: 'The user checks where the sign-in comes from, types the number from the other screen and approves.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/push-approval#step-4-mount-the-approval-page',
  config: {
    app: {
      two_factor_settings: {
        policy: 'required',
        enabled_methods: ['totp', 'push_webpush'],
      },
    },
    props: { PassflowProvider: { signInRequired: false, deviceKey: true }, PassflowFlow: { pathPrefix: '/push' } },
    url: '<app>/push/push-approval?challenge_id=<challenge-id>',
    account: `turned on sign-in approvals in this browser, which still holds its device key after the user signed out; ${PUSH_SERVER}`,
  },
  mocksFrom: ['push-runtime.helpers.ts', 'push-approval.spec.ts', 'enrollment-contract.helpers.ts'],
  mocks: async (page, config) => {
    decisions = [];
    await factorBoundary(page);
    await totpWithoutDeviceTrust(page);
    await onFactorPost(page, factorPaths.totp, (route) => route.fulfill({ headers: corsHeaders, json: session }));
    await mockRoute(page, '/auth/push/approval/info', 'POST', (request) => {
      const body = signed(request);
      expect(body.challenge_id).toBe(challengeId);
      assertProof(body.proof, 'push_info', proofHash(challengeId));
      return { json: info({ ip: '203.0.113.9', attempts_left: 3, location: 'Lisbon, Portugal' }) };
    });
    await mockRoute(page, '/auth/push/approval/decide', 'POST', (request) => {
      decisions.push({ body: signed(request), authorization: request.headers().authorization });
      return { json: { state: 'approved' } };
    });
    await serveApp(page, config.app);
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
        // The device key stays in IndexedDB; the sign-in that made it goes.
        await page.evaluate(() => {
          for (const key of ['access', 'refresh', 'id_token']) localStorage.removeItem(key);
          sessionStorage.clear();
        });
        expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(session.id_token);
        await page.context().clearCookies();
      },
    },
    {
      title: 'Open the approval page from the notification',
      run: async (page) => {
        await page.goto(`/push/push-approval?challenge_id=${challengeId}`);
        await expect(page.getByRole('heading', { name: 'Approve sign-in' })).toBeVisible();
        for (const detail of ['Acme Portal', 'Chrome', 'macOS', 'Lisbon, Portugal', '203.0.113.9']) {
          await expect(page.getByText(detail, { exact: true })).toBeVisible();
        }
        await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled();
      },
    },
    {
      title: 'Type the number from the sign-in screen',
      run: async (page) => {
        await page.getByLabel('Number from the sign-in screen', { exact: true }).pressSequentially(shownNumber);
        await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled();
        expect(decisions).toEqual([]);
      },
    },
    {
      title: 'Approve the sign-in',
      run: async (page) => {
        await page.getByRole('button', { name: 'Approve', exact: true }).click();
        await expect(page.getByRole('status')).toContainText('Approved. Go back to your sign-in screen.');
        expect(decisions).toHaveLength(1);
        const [decision] = decisions;
        expect(decision?.authorization).toBeUndefined();
        expect(decision?.body).toMatchObject({ challenge_id: challengeId, decision: 'approve', number: shownNumber });
        assertProof(decision?.body.proof, 'push_approve', proofHash(challengeId, shownNumber));
        expect(await page.evaluate(() => localStorage.getItem('access'))).toBeNull();
      },
    },
  ],
});
