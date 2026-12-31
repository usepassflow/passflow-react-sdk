import { expect } from '../../../fixture';
import { serveApp, signInWithPassword } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import {
  chooseRecoveryMethod,
  corsHeaders,
  factorChallenge,
  factorPaths,
  installEnrollmentBoundary,
  onFactorPost,
  onState,
} from '../../enrollment-contract.helpers';

const answer = tokens();
let verified: unknown[] = [];

usecase({
  id: '2fa-recovery-code',
  title: 'Second factor: a recovery code',
  surface: 'sdk',
  family: 'second-factor',
  description:
    'The user has no access to their authenticator app. They choose another way and finish the sign-in with one of their saved recovery codes.',
  summary: 'A user without the authenticator app chooses another way and signs in with a saved recovery code.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/recovery-codes#what-the-user-sees',
  config: {
    app: {
      two_factor_settings: { policy: 'required', enabled_methods: ['totp'] },
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    account: 'has an authenticator app set up, and at least one unused recovery code',
  },
  mocksFrom: ['enrollment-contract.helpers.ts', 'two-factor-multi-method.spec.ts'],
  mocks: async (page, config) => {
    verified = [];
    await installEnrollmentBoundary(page);
    await onState(page, (route) =>
      route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', device_trust_available: false } }),
    );
    await onFactorPost(page, factorPaths.challenge, (route) =>
      route.fulfill({
        headers: corsHeaders,
        json: factorChallenge({
          method: 'totp',
          totp_digits: 6,
          account_hint: 'm***@example.com',
          device_trust_available: false,
        }),
      }),
    );
    await onFactorPost(page, factorPaths.alternative, (route) =>
      route.fulfill({
        headers: corsHeaders,
        json: factorChallenge({
          challenge_id: 'recovery-factor-challenge',
          method: 'recovery_codes',
          alternative_methods: ['totp'],
          account_hint: 'm***@example.com',
          device_trust_available: false,
        }),
      }),
    );
    await onFactorPost(page, factorPaths.recovery, (route) => {
      verified.push(route.request().postDataJSON());
      return route.fulfill({ headers: corsHeaders, json: answer });
    });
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
      title: 'Sign in with email and password',
      run: async (page) => {
        await signInWithPassword(page);
        await expect(page).toHaveURL((url) => url.pathname === '/web/two-factor-verify');
        await expect(page.getByRole('heading', { name: 'Two-Factor Authentication' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Use another way', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Choose another way, then the recovery code',
      run: async (page) => {
        await chooseRecoveryMethod(page);
        await expect(page.getByRole('heading', { name: 'Use Recovery Code' })).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'Recovery Code', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Type a saved recovery code',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Recovery Code', exact: true }).fill('ABCD-EFGH-JKLM');
        await expect(page.getByRole('button', { name: 'Verify', exact: true })).toBeEnabled();
        expect(verified).toEqual([]);
      },
    },
    {
      title: 'Verify and finish the sign-in',
      run: async (page) => {
        await page.getByRole('button', { name: 'Verify', exact: true }).click();
        await expectSignedIn(page, answer);
        expect(verified).toMatchObject([{ recovery_code: 'ABCD-EFGH-JKLM' }]);
      },
    },
  ],
});
