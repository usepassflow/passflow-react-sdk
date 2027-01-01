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
let switches: unknown[] = [];
let verified: unknown[] = [];

usecase({
  id: '2fa-choose-another-method',
  title: 'Choose another second factor',
  surface: 'sdk',
  family: 'second-factor',
  description:
    'The sign-in asks for the authenticator code first. The user opens the list of other ways, asks for a text message instead, and finishes with the texted code.',
  summary: 'The user opens the list of other ways, asks for a text message, and finishes with the texted code.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#choose-another-second-factor',
  config: {
    app: {
      two_factor_settings: { policy: 'required', enabled_methods: ['totp', 'email_otp', 'sms_otp'] },
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    account: 'has an authenticator app, a verified email address, a verified phone number and unused recovery codes',
  },
  mocksFrom: ['enrollment-contract.helpers.ts', 'two-factor-multi-method.spec.ts', 'two-factor-sent-code.spec.ts'],
  mocks: async (page, config) => {
    verified = [];
    switches = [];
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
          alternative_methods: ['email_otp', 'sms_otp', 'recovery_codes'],
          account_hint: 'm***@example.com',
          device_trust_available: false,
        }),
      }),
    );
    await onFactorPost(page, factorPaths.alternative, (route) => {
      switches.push(route.request().postDataJSON());
      return route.fulfill({
        headers: corsHeaders,
        json: factorChallenge({
          challenge_id: 'texted-challenge',
          method: 'sms_otp',
          alternative_methods: ['totp', 'email_otp', 'recovery_codes'],
          code_sent_to: '***-***-0101',
          code_digits: 6,
          expires_in_minutes: 4,
          account_hint: 'm***@example.com',
          device_trust_available: false,
        }),
      });
    });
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
        await expect(page.getByText('Enter the 6-digit code from your authenticator app')).toBeVisible();
      },
    },
    {
      title: 'Open the other ways to sign in',
      run: async (page) => {
        await page.getByRole('button', { name: 'Use another way', exact: true }).click();
        await expect(page.getByText('Choose another way to sign in')).toBeVisible();
        await expect(page.getByRole('list', { name: 'Other ways to sign in' }).getByRole('button')).toHaveText([
          'Email code',
          'Text message code',
          'Recovery code',
        ]);
        expect(switches).toEqual([]);
      },
    },
    {
      title: 'Choose the text message code',
      run: async (page) => {
        await page.getByRole('button', { name: 'Text message code', exact: true }).click();
        await expect(page.getByText('Enter the code we texted you', { exact: true })).toBeVisible();
        await expect(page.getByText('We sent a code to ***-***-0101. It expires in 4 minutes.')).toBeVisible();
        expect(switches).toMatchObject([{ challenge_id: 'first-factor-challenge', method: 'sms_otp' }]);
      },
    },
    {
      title: 'Type the texted code and finish the sign-in',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await expectSignedIn(page, answer);
        expect(verified).toEqual([{ challenge_id: 'texted-challenge', method: 'sms_otp', response: '123456' }]);
      },
    },
  ],
});
