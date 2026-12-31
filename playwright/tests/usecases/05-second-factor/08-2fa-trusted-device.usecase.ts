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
  id: '2fa-trusted-device',
  title: 'Trust this device',
  surface: 'sdk',
  family: 'second-factor',
  description:
    'The user turns on "Trust this device" before typing the authenticator code. The server then skips the second factor for this app in this browser until the trust runs out, which is not shown.',
  summary: 'The user ticks "Trust this device" before the code, so this browser skips the second factor for a while.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/two-factor-totp#step-5-trust-a-device',
  config: {
    app: {
      two_factor_settings: {
        policy: 'required',
        enabled_methods: ['totp'],
        device_trust_enabled: true,
        device_trust_duration_days: 30,
      },
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    account: 'has an authenticator app set up and unused recovery codes, and has not trusted this browser yet',
  },
  mocksFrom: ['enrollment-contract.helpers.ts', 'trust-device-availability.spec.ts'],
  mocks: async (page, config) => {
    verified = [];
    await installEnrollmentBoundary(page);
    await onState(page, (route) =>
      route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', device_trust_available: true } }),
    );
    await onFactorPost(page, factorPaths.challenge, (route) =>
      route.fulfill({
        headers: corsHeaders,
        json: factorChallenge({
          method: 'totp',
          totp_digits: 6,
          account_hint: 'm***@example.com',
          device_trust_available: true,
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
        await expect(page.getByRole('switch', { name: 'Trust this device' })).not.toBeChecked();
      },
    },
    {
      title: 'Turn on "Trust this device"',
      run: async (page) => {
        await page.getByText('Trust this device', { exact: true }).click();
        await expect(page.getByRole('switch', { name: 'Trust this device' })).toBeChecked();
      },
    },
    {
      title: 'Type the authenticator code and finish the sign-in',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await expectSignedIn(page, answer);
        expect(verified).toMatchObject([{ code: '123456', trust_device: true }]);
      },
    },
  ],
});
