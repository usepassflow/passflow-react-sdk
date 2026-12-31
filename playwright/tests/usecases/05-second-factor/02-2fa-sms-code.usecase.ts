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
  id: '2fa-sms-code',
  title: 'Second factor: a texted code',
  surface: 'sdk',
  family: 'second-factor',
  description:
    'After the password, Passflow texts a code to the phone number the user has verified. This app sets its texted codes to four digits, so the form shows four boxes, and the last digit finishes the sign-in. There is nothing to set up first.',
  summary: 'After the password Passflow texts a code to the verified phone number, and the user types it.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/two-factor-email-sms#step-2-what-the-user-sees',
  config: {
    app: {
      two_factor_settings: { policy: 'required', enabled_methods: ['sms_otp'], sms_otp_settings: { code_length: 4 } },
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    account: 'has a verified phone number, and no authenticator app or recovery codes',
  },
  mocksFrom: ['enrollment-contract.helpers.ts', 'two-factor-sent-code.spec.ts'],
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
          method: 'sms_otp',
          suggested_method: 'sms_otp',
          alternative_methods: undefined,
          code_sent_to: '***-***-0101',
          code_digits: 4,
          expires_in_minutes: 4,
          account_hint: 'm***@example.com',
          device_trust_available: false,
        }),
      }),
    );
    // Sent codes are verified on the same path as a passkey, with their own method.
    await onFactorPost(page, factorPaths.passkey, (route) => {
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
        await expect(page.getByText('Enter the code we texted you', { exact: true })).toBeVisible();
        await expect(page.getByText('We sent a code to ***-***-0101. It expires in 4 minutes.')).toBeVisible();
        await expect(page.locator('.passflow-field-otp')).toHaveCount(4);
        await expect(page.getByRole('button', { name: 'Use another way', exact: true })).toHaveCount(0);
      },
    },
    {
      title: 'Type the texted code and finish the sign-in',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('1234');
        await expectSignedIn(page, answer);
        expect(verified).toEqual([{ challenge_id: 'first-factor-challenge', method: 'sms_otp', response: '1234' }]);
      },
    },
  ],
});
