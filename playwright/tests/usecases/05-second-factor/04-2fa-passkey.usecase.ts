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
import { expectedAssertion, passkeyPrompts, publicKeyOptions, stubPasskey } from '../../two-factor-passkey.helpers';

const answer = tokens();
let verified: unknown[] = [];

usecase({
  id: '2fa-passkey',
  title: 'Second factor: a passkey',
  surface: 'sdk',
  family: 'second-factor',
  tags: ['@passkey'],
  description:
    'After the password, the user finishes the sign-in with a passkey. The browser prompt opens only when the user presses the button.',
  summary: 'After the password the user presses the button and finishes the sign-in with a passkey.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/two-factor-passkey#what-the-user-sees',
  config: {
    app: {
      two_factor_settings: { policy: 'required', enabled_methods: ['passkey'] },
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    account: 'has a passkey registered for the sign-in page, and no other second factor',
  },
  mocksFrom: ['two-factor-passkey.helpers.ts', 'enrollment-contract.helpers.ts', 'two-factor-multi-method.spec.ts'],
  mocks: async (page, config) => {
    verified = [];
    await stubPasskey(page);
    await installEnrollmentBoundary(page);
    await onState(page, (route) =>
      route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', device_trust_available: false } }),
    );
    await onFactorPost(page, factorPaths.challenge, (route) =>
      route.fulfill({
        headers: corsHeaders,
        json: factorChallenge({
          method: 'passkey',
          suggested_method: 'passkey',
          alternative_methods: undefined,
          webauthn_options: publicKeyOptions,
          account_hint: 'm***@example.com',
          device_trust_available: false,
        }),
      }),
    );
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
        await expect(page.getByText('Use your passkey to finish signing in')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Use your passkey', exact: true })).toBeEnabled();
        expect(await passkeyPrompts(page)).toBe(0);
      },
    },
    {
      title: 'Use the passkey and finish the sign-in',
      run: async (page) => {
        await page.getByRole('button', { name: 'Use your passkey', exact: true }).click();
        await expectSignedIn(page, answer);
        expect(verified).toMatchObject([{ challenge_id: 'first-factor-challenge', method: 'passkey' }]);
        const [{ response }] = verified as [{ response: string }];
        expect(JSON.parse(response)).toMatchObject(expectedAssertion);
      },
    },
  ],
});
