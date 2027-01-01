import { PassflowFlow, useSignUp } from '@passflow/react';
import { act, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { credentials, page, ready, refused, setupText, usePage } from '../../../../tests/unit/support/cookie-page';

// Fixed copy from the redirect contract, independent of the package's error helpers.
const messages = [
  ['error.registration.email.domain_not_allowed', "Your email domain can't be used to sign up here."],
  ['error.registration.email.required', 'An email address is required to sign up.'],
  [
    'error.registration.email.not_verified_by_provider',
    'Your login provider did not confirm this email address. Sign up with your email address or use another login method.',
  ],
  ['error.invite.email.domain_not_allowed', "Your email domain can't be used for this invitation."],
  ['error.verification.code.rate_limited', 'Too many codes were requested. Wait a few minutes, then try again.'],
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
  ['error.sso.upstream_refused', "Your organization's sign-in refused the request. Contact your administrator."],
  ['error.sso.token_invalid', "We couldn't verify the answer from your organization's sign-in. Contact your administrator."],
  [
    'error.sso.email_not_verified',
    "Your organization's sign-in hasn't verified your email address. Contact your administrator.",
  ],
  ['error.sso.identity_mismatch', 'You signed in with a different account than expected. Sign in with the right one.'],
  [
    'error.sso.wrong_account',
    'You signed in at your identity provider with a different account than expected. Sign out there and try again.',
  ],
  [
    'error.federated.email.merge.not.allowed',
    'You already have an account with this email address. Sign in with your email instead.',
  ],
  ['error.sso.reauthentication_required', "Sign in again with your organization's account."],
  ['error.federated.native.start_again', 'The Google sign-in was not finished. Start it again.'],
  [
    'error.api.password.change.required',
    'You must change your password before you can sign in. Reset your password to continue.',
  ],
  [
    'error.api.login.email_shared_unverified',
    'More than one account uses this email address. Sign in with a link sent to your email.',
  ],
  // REQ-5 REQ-6
  ['error.api.login_gate.refused', "You don't have access to this app."],
  ['error.api.hook.denied', 'This sign-in was refused.'],
  ['error.api.sign_in.refused', "We couldn't sign you in. Contact support."],
  ['error.service.unavailable', 'Passflow is temporarily unavailable. Please try again in a moment.'],
  ['error.api.app.cookie.requires.pkce', setupText],
  ['error.api.origin.not.allowed', setupText],
  ['COOKIE_DELIVERY_NOT_SUPPORTED', setupText],
  ['error.unknown', "We couldn't continue this authentication request. Return to the service and try again."],
] as const;

describe('Errors after returning to the app', () => {
  it.each(messages)('shows only fixed copy for %s, never the query message', async (error, expected) => {
    const message = 'Untrusted return text: click here & sign in again';
    const path = `/web/signin?${new URLSearchParams({ error, message })}`;
    const net = page({ path, recordLocation: false, provider: { parseQueryParams: true } });
    render(<PassflowFlow pathPrefix='/web' />, { wrapper: net.Provider });
    expect(await screen.findByText(expected, { exact: true })).toBeTruthy();
    expect(document.body.textContent).not.toContain('Untrusted return text');
  });

  it.each(['error.registration.email.domain_not_allowed', 'error.registration.email.required'])(
    'keeps localized text for %s from the API rather than the address bar',
    async (id) => {
      const net = page();
      const message = 'Adresse refusée par la politique de cette application.';
      net.routes.set('/auth/register', refused(403, id, message));
      const { result } = renderHook(() => ({ ...usePage(), form: useSignUp() }), { wrapper: net.Provider });
      await ready(result);
      await act(async () => {
        expect(await result.current.form.fetch({ user: credentials }, 'password')).toBe(false);
      });
      expect(result.current.form.error?.message).toBe(message);
    },
  );
});
