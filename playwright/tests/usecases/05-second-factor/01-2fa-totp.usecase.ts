import { expect } from '../../../fixture';
import { serveApp, signInWithPassword } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import {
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
  id: '2fa-totp',
  title: 'Second factor: an authenticator code',
  surface: 'sdk',
  family: 'second-factor',
  description:
    'After the password, the user types the 6-digit code from their authenticator app. The sign-in finishes on the last digit.',
  summary:
    'After the password the user types the six-digit code from an authenticator app, and the last digit finishes the sign-in.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/two-factor-totp#step-3-sign-in-with-the-code',
  config: {
    app: {
      two_factor_settings: { policy: 'required', enabled_methods: ['totp'] },
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    account: 'has an authenticator app set up, and unused recovery codes',
  },
  mocksFrom: ['enrollment-contract.helpers.ts', 'second-factor-code-entry.spec.ts'],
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
    await onFactorPost(page, factorPaths.totp, (route) => {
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
        await expect(page.getByText('Enter the 6-digit code from your authenticator app')).toBeVisible();
      },
    },
    {
      title: 'Type the authenticator code and finish the sign-in',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await expectSignedIn(page, answer);
        expect(verified).toMatchObject([{ code: '123456' }]);
      },
    },
  ],
});
