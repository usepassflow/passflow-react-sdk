import { expect, test } from '../fixture';
import { noRetry, setupText } from './cookie-app.helpers';
import { errorBody, setupEmailFlow, submitCredentials } from './email-verification.helpers';

// The redirect is user input, even when its id is recognized.
const redirects = [
  ['error.registration.email.domain_not_allowed', "Your email domain can't be used to sign up here."],
  ['error.registration.email.required', 'An email address is required to sign up.'],
  [
    'error.registration.email.not_verified_by_provider',
    'Your login provider did not confirm this email address. Sign up with your email address or use another login method.',
  ],
  ['error.invite.email.domain_not_allowed', "Your email domain can't be used for this invitation."],
  ['error.verification.code.rate_limited', 'Too many codes were requested. Wait a few minutes, then try again.'],
  ['error.api.rate_limited', 'Too many requests. Try again later.'],
  ['error.passwordless.rate_limited', 'Too many codes or links were requested. Wait a few minutes, then try again.'],
  ['error.otp.incorrect', 'The code is wrong. Start again.'],
  ['error.otp.expired', 'The code or link has expired. Start again.'],
  ['error.otp.already.used', 'The code or link was already used. Start again.'],
  ['error.challenge.address.changed', 'Your address changed during the sign-in. Start again.'],
  ['error.challenge.app_mismatch', 'This sign-in belongs to another service. Start again from the service you want to use.'],
  ['error.email.verification.required', 'Verify your email address first, then sign in.'],
  ['error.registration.continuation.invalid', 'This registration link is invalid or has expired. Start again.'],
  ['error.api.federated.continue.used', 'This sign-in link was already used or has expired. Start again.'],
  ['error.api.plan.upgrade_required', 'Sign-in to this service is paused. Contact its administrator.'],
  ['error.sso.unavailable', "Your organization's sign-in is unavailable. Try again later."],
  [
    'error.sso.upstream_refused',
    "Your organization's sign-in refused the request. Contact your administrator.",
  ],
  [
    'error.sso.token_invalid',
    "We couldn't verify the answer from your organization's sign-in. Contact your administrator.",
  ],
  [
    'error.sso.email_not_verified',
    "Your organization's sign-in hasn't verified your email address. Contact your administrator.",
  ],
  [
    'error.sso.identity_mismatch',
    'You signed in with a different account than expected. Sign in with the right one.',
  ],
  [
    'error.sso.wrong_account',
    'You signed in at your identity provider with a different account than expected. Sign out there and try again.',
  ],
  [
    'error.sso.organization_account_required',
    "This Google account does not belong to an organization. Sign in with your company's Google account.",
  ],
  [
    'error.federated.email.merge.not.allowed',
    'You already have an account with this email address. Sign in with your email instead.',
  ],
  [
    'error.federated.email.belongs_to_connection',
    "An account with this email address signs in through your company. Use your company's sign-in.",
  ],
  ['error.company.login_required', 'To use this email address, log in through your company.'],
  ['error.sso.already_connected', 'Your account is already connected to a different login of your organization. Contact your administrator.'],
  ['error.sso.reauthentication_required', "Sign in again with your organization's account."],
  ['error.sso.no_cookie', 'The sign-in was not finished. Start it again.'],
  ['error.sso.continue_used', 'The sign-in was not finished. Start it again.'],
  [
    'error.auth.flow.connection.required',
    'This service signs its users in through its own identity provider. Sign in with it to continue.',
  ],
  [
    'error.sso.email.taken',
    'An account with this email address exists, but it is not connected to this sign-in. Sign in as you did before, or ask your administrator to connect it.',
  ],
  ['error.federated.native.start_again', 'The Google sign-in was not finished. Start it again.'],
  [
    'error.api.password.change.required',
    'You must change your password before you can sign in. Reset your password to continue.',
  ],
  [
    'error.api.login.email_shared_unverified',
    'More than one account uses this email address. Sign in with a link sent to your email.',
  ],
  // REQ-5 REQ-6 REQ-14
  ['error.api.login_gate.refused', "You don't have access to this app."],
  ['error.api.hook.denied', 'This sign-in was refused.'],
  ['error.api.sign_in.refused', "We couldn't sign you in. Contact support."],
  ['error.service.unavailable', 'Passflow is temporarily unavailable. Please try again in a moment.'],
  ['error.api.app.cookie.requires.pkce', setupText],
  ['error.api.origin.not.allowed', setupText],
  ['COOKIE_DELIVERY_NOT_SUPPORTED', setupText],
  ['error.unknown', "We couldn't continue this authentication request. Return to the service and try again."],
] as const;

for (const [error, copy] of redirects) {
  test(`a redirect reporting ${error} shows the fixed explanation, never the supplied message`, async ({ page }) => {
    await setupEmailFlow(page);
    const marker = 'Call fake support at 555-0199';
    const message = `${marker} & send your code to support@example.invalid`;
    // Also catch a message briefly rendered before the final error screen.
    await page.addInitScript((marker) => {
      const observer = new MutationObserver((changes) => {
        for (const change of changes) {
          const nodes = change.type === 'characterData' ? [change.target] : Array.from(change.addedNodes);
          if (nodes.some((node) => node.textContent?.includes(marker)) || change.oldValue?.includes(marker)) {
            document.documentElement.dataset.unsafeRedirectText = 'seen';
          }
        }
      });
      observer.observe(document, { subtree: true, childList: true, characterData: true, characterDataOldValue: true });
    }, marker);
    await page.goto(`/web/signin?${new URLSearchParams({ error, message })}`);

    await expect(page.getByText(copy, { exact: true })).toBeVisible();
    await expect(page.getByText(marker)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.dataset.unsafeRedirectText)).toBeUndefined();
    if (copy === setupText) await noRetry(page);
    if (copy === setupText || error === 'error.api.login_gate.refused' || error === 'error.api.hook.denied') {
      await expect(page.getByRole('button', { name: 'Go back', exact: true })).toBeEnabled();
    }
  });
}

test('a domain policy refusal in a registration response keeps the server translation', async ({ page }) => {
  const message = 'Votre domaine ne permet pas cette inscription.';
  await setupEmailFlow(page);
  await page.route('**/auth/register', (route) =>
    route.fulfill({
      status: 403,
      json: errorBody('error.registration.email.domain_not_allowed', message, 403, '/auth/register'),
    }),
  );
  await submitCredentials(page, 'signup');
  await expect(page.getByRole('alert')).toHaveText(message);
});
