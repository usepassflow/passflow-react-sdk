import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { corsHeaders, factorChallenge, factorPaths, onFactorPost, screen } from '../../enrollment-contract.helpers';
import { endpoint, noSetupLink, ok, paths, runtime } from '../../enrollment-runtime.helpers';
import { fillCredentials } from '../../passwordless-approval.helpers';

const answer = tokens();
let http: Awaited<ReturnType<typeof runtime>>;

catalogueEntry({
  id: 'enrol-verify',
  title: 'Two-factor sign-in when the user already has an authenticator',
  surface: 'sdk',
  family: 'enrolment',
  description:
    'After the password the server says the user already has a second factor. The form asks for the authenticator code at once and offers no setup.',
  docs: 'https://docs.usepassflow.com/guides/authentication/two-factor-totp#step-3-sign-in-with-the-code',
  config: {
    app: { two_factor_settings: { policy: 'optional', enabled_methods: ['totp', 'recovery_codes'] } },
    props: { PassflowFlow: { pathPrefix: '/web' } },
    account: 'has an authenticator app set up: enrolment state "verify" (server src/web/api/2fa_enrolment.go, enrolment)',
  },
  mocksFrom: ['enrollment-runtime.helpers.ts', 'enrollment-errors.contract.spec.ts'],
  mocks: async (page, config) => {
    http = await runtime(page, 'verify');
    // Device trust is off in this app, and the server says so in both answers.
    await endpoint(page, paths.read, [ok({ enrollment: 'verify', device_trust_available: false, totp_digits: 6 })]);
    await onFactorPost(page, factorPaths.challenge, (route) =>
      route.fulfill({ headers: corsHeaders, json: factorChallenge({ totp_digits: 6, device_trust_available: false }) }),
    );
    await endpoint(page, paths.verify, [ok(answer)]);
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
        await fillCredentials(page);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect(screen(page, 'verify')).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toHaveCount(0);
        await expect(page.getByRole('switch', { name: 'Trust this device' })).toHaveCount(0);
        await noSetupLink(page);
        http.readOnly();
      },
    },
    {
      title: 'Type the authenticator code',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await expectSignedIn(page, answer);
        expect(http.count(paths.begin)).toBe(0);
        expect(http.count(paths.verify)).toBe(1);
      },
    },
  ],
});
