import { PassflowError, PassflowOidcError } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import {
  approvalErrorFrom,
  authErrorFrom,
  authRedirectErrorFrom,
  emailCodeErrorMessage,
  federatedStartErrorMessage,
  invitationErrorMessageFrom,
  invitationJoinErrorFrom,
  newPasswordErrorMessage,
  passwordlessCompleteErrorMessage,
  serverMessageFor,
  setupErrorMessageFrom,
  ssoStartErrorMessage,
} from '../auth-error';
import { classifyTwoFactorError, getUserFriendlyErrorMessage, isTerminalTwoFactorError } from '../classify-two-factor-error';

const setupText = 'This service is not set up correctly. Contact its administrator.';
const refusal = (id: string, status = 403) =>
  new PassflowError({ id, message: 'Operator detail', status, location: '', time: '' });

describe.each([
  ['error.api.app.cookie.requires.pkce', refusal('error.api.app.cookie.requires.pkce', 400)],
  ['error.api.origin.not.allowed', refusal('error.api.origin.not.allowed')],
  ['COOKIE_DELIVERY_NOT_SUPPORTED', new PassflowOidcError('COOKIE_DELIVERY_NOT_SUPPORTED', 'Operator detail')],
  ['CONFIDENTIAL_CLIENT', new PassflowOidcError('CONFIDENTIAL_CLIENT', 'Operator detail')],
  ['SECURE_CONTEXT_REQUIRED', new PassflowOidcError('SECURE_CONTEXT_REQUIRED', 'Operator detail')],
  ['APP_ID_MISSING', new PassflowOidcError('APP_ID_MISSING', 'Operator detail')],
])('a setup error shows the setup text: %s', (_id, error) => {
  it.each<[string, (error: unknown) => string | null]>([
    ['setupErrorMessageFrom', setupErrorMessageFrom],
    ['serverMessageFor', serverMessageFor],
    ['invitationJoinErrorFrom', invitationJoinErrorFrom],
    ['emailCodeErrorMessage', emailCodeErrorMessage],
    ['newPasswordErrorMessage', newPasswordErrorMessage],
    ['passwordlessCompleteErrorMessage', passwordlessCompleteErrorMessage],
    ['ssoStartErrorMessage', ssoStartErrorMessage],
    ['federatedStartErrorMessage', federatedStartErrorMessage],
  ])('%s', (_name, messageOf) => {
    expect(messageOf(error)).toBe(setupText);
  });

  it('authErrorFrom, as a form error on every flow and operation', () => {
    for (const flow of ['sign-in', 'sign-up'] as const) {
      for (const operation of ['password', 'passwordless', 'passkey', 'security-key', 'google-native'] as const) {
        expect(authErrorFrom(error, flow, operation)).toEqual({ message: setupText, scope: 'form' });
      }
    }
  });

  it('approvalErrorFrom, with nothing more to do on the screen', () => {
    expect(approvalErrorFrom(error)).toEqual({ message: setupText, terminal: true });
  });

  it('classifyTwoFactorError', () => {
    const classified = classifyTwoFactorError(error);
    expect(classified.type).toBe('generic');
    expect(getUserFriendlyErrorMessage(classified)).toBe(setupText);
  });
});

it.each([
  refusal('error.internal', 500),
  new PassflowOidcError('STORAGE_UNAVAILABLE', 'No storage'),
  new Error('x'),
  null,
  undefined,
])('no other error is a setup error: %s', (error) => {
  expect(setupErrorMessageFrom(error)).toBeNull();
});

const generic = "We couldn't continue this authentication request. Return to the service and try again.";

describe('the error a redirect came back with', () => {
  it.each([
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
    [
      'error.sso.organization_account_required',
      "This Google account does not belong to an organization. Sign in with your company's Google account.",
    ],
    [
      'error.federated.email.belongs_to_connection',
      "An account with this email address signs in through your company. Use your company's sign-in.",
    ],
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
    [
      'error.sso.already_connected',
      'Your account is already connected to a different login of your organization. Contact your administrator.',
    ],
    ['error.sso.start_failed', generic],
    ['error.sso.reauthentication_required', "Sign in again with your organization's account."],
    ['error.company.login_required', 'To use this email address, log in through your company.'],
    ['error.federated.native.start_again', 'The Google sign-in was not finished. Start it again.'],
    [
      'error.api.password.change.required',
      'You must change your password before you can sign in. Reset your password to continue.',
    ],
    [
      'error.api.login.email_shared_unverified',
      'More than one account uses this email address. Sign in with a link sent to your email.',
    ],
    ['error.api.sign_in.refused', "We couldn't sign you in. Contact support."],
    ['error.service.unavailable', 'Passflow is temporarily unavailable. Please try again in a moment.'],
    ['error.api.app.cookie.requires.pkce', setupText],
    ['error.api.origin.not.allowed', setupText],
    ['COOKIE_DELIVERY_NOT_SUPPORTED', setupText],
    ['error.sso.something_new', generic],
    // Only an answer to the page names these, never a redirect.
    ['error.sso.connection_id_required', generic],
    ['error.sso.login_page.not_found', generic],
    // The ids from before SSO had its own.
    ['error.federated.connection.unavailable', generic],
    ['error.federated.connection.wrong_account', generic],
    ['constructor', generic],
  ])('%s has a fixed text', (id, text) => {
    expect(authRedirectErrorFrom(id)).toBe(text);
  });

  const link = 'This invitation link is invalid or has expired.';
  const expired = 'This invitation has expired. Ask for a new one.';
  const notJoined = "The sign-in was not completed, so you haven't joined yet. To join, open your invitation link again.";
  const domain = "Your email domain can't be used for this invitation.";
  const otherAddress = 'This invitation is for another email address. Open your invitation link again and use that address.';
  const unverified = "Your email address isn't verified yet. To accept this invitation, switch accounts and log in again.";
  const member = 'You already belong to this workspace. Open the service and sign in there.';

  it.each([
    // [id, text on an ordinary return, text when the sign-in started from an invitation]
    ['error.federated.access_denied.error', generic, notJoined],
    ['error.api.token.parse.error', generic, link],
    ['error.token.invalid.error', generic, link],
    ['error.api.invite.archived', link, link],
    ['error.api.invite.expired', expired, expired],
    ['error.invalid.invite.token.bad.invitee', link, link],
    ['error.api.invite.email.mismatch', otherAddress, otherAddress],
    ['error.api.invite.email.unverified', unverified, unverified],
    ['error.api.invite.user.already.has.role', member, member],
    ['error.invite.email.domain_not_allowed', domain, domain],
  ])('%s after a sign-in with an invitation', (id, ordinary, invited) => {
    expect(authRedirectErrorFrom(id)).toBe(ordinary);
    expect(authRedirectErrorFrom(id, true)).toBe(invited);
  });

  const refused = "Your organization's sign-in refused the request. Contact your administrator.";

  it.each([
    // [id, text on an ordinary return, whether opening the invitation again can help]
    ['error.sso.upstream_refused', refused, true],
    ['error.company.login_required', 'To use this email address, log in through your company.', true],
    [
      'error.sso.wrong_account',
      'You signed in at your identity provider with a different account than expected. Sign out there and try again.',
      true,
    ],
    [
      'error.federated.email.merge.not.allowed',
      'You already have an account with this email address. Sign in with your email instead.',
      true,
    ],
    ['error.api.federated.continue.used', 'This sign-in link was already used or has expired. Start again.', true],
    ['error.registration.email.domain_not_allowed', "Your email domain can't be used to sign up here.", false],
    ['error.invite.email.domain_not_allowed', domain, false],
    ['error.api.plan.upgrade_required', 'Sign-in to this service is paused. Contact its administrator.', false],
    ['error.api.sign_in.refused', "We couldn't sign you in. Contact support.", false],
    ['error.service.unavailable', 'Passflow is temporarily unavailable. Please try again in a moment.', false],
    ['error.api.origin.not.allowed', setupText, false],
  ])('%s asks an invited person to open the invitation again only where that helps', (id, text, helps) => {
    expect(authRedirectErrorFrom(id)).toBe(text);
    expect(authRedirectErrorFrom(id, true)).toBe(helps ? `${text} To join, open your invitation link again.` : text);
  });

  describe.each([
    ['error.api.invite.archived', link],
    ['error.api.invite.expired', expired],
    ['error.invalid.invite.token.bad.invitee', link],
    ['error.api.invite.email.mismatch', otherAddress],
    ['error.api.invite.email.unverified', unverified],
    ['error.api.invite.user.already.has.role', member],
  ])('%s in an API answer has the same fixed text', (id, text) => {
    const error = new PassflowError({ id, message: 'Operator detail', status: 400, location: '', time: '' });

    it.each<[string, (error: unknown) => string | null]>([
      ['serverMessageFor', serverMessageFor],
      ['invitationErrorMessageFrom', invitationErrorMessageFrom],
      ['emailCodeErrorMessage', emailCodeErrorMessage],
      ['newPasswordErrorMessage', newPasswordErrorMessage],
      ['passwordlessCompleteErrorMessage', passwordlessCompleteErrorMessage],
      ['invitationJoinErrorFrom', invitationJoinErrorFrom],
    ])('%s', (_name, messageOf) => {
      expect(messageOf(error)).toBe(text);
    });

    it('classifyTwoFactorError', () => {
      const classified = classifyTwoFactorError(error);
      expect(classified).toEqual({ type: 'invitation_refused', message: text, isRecoverable: true });
      expect(isTerminalTwoFactorError(classified.type)).toBe(true);
      expect(getUserFriendlyErrorMessage(classified)).toBe(text);
    });

    it('authErrorFrom, as a form error on every flow and operation', () => {
      for (const flow of ['sign-in', 'sign-up'] as const) {
        for (const operation of ['password', 'passwordless', 'passkey', 'security-key', 'google-native'] as const) {
          expect(authErrorFrom(error, flow, operation)).toEqual({ message: text, scope: 'form' });
        }
      }
    });
  });

  it.each([
    'error.api.token.parse.error',
    'error.token.invalid.error',
    'error.api.invite.role.missing',
    'error.api.invite.external.id.mismatch',
    'error.not.found',
    'constructor',
  ])("keeps the server's own words for %s out of an API answer", (id) => {
    const error = { id, message: 'Operator detail', status: 400 };
    expect(serverMessageFor(error)).toBeNull();
    expect(invitationErrorMessageFrom(error)).toBeNull();
    expect(authErrorFrom(error, 'sign-up', 'password')).toEqual({
      message: "We couldn't create your account. Check the information you entered and try again.",
      scope: 'form',
    });
    expect(invitationJoinErrorFrom(error)).toBe("We couldn't accept this invitation. Try again.");
  });

  it('a 500 under an invitation id is a failed read, not a refused invitation', () => {
    const error = refusal('error.invalid.invite.token.bad.invitee', 500);
    expect(invitationErrorMessageFrom(error)).toBeNull();
    expect(invitationJoinErrorFrom(error)).toBe("We couldn't accept this invitation. Try again.");
    expect(classifyTwoFactorError(error).type).not.toBe('invitation_refused');
  });

  it('classifyTwoFactorError: a refused invitation ends a send whose answer names other methods, and a 401 stays expired', () => {
    const refused = refusal('error.api.invite.archived', 400);
    const challenge = { challenge_id: 'c1', suggested_method: 'email_otp', alternative_methods: ['totp'] };
    expect(classifyTwoFactorError(Object.assign(refused, { challenge })).type).toBe('invitation_refused');
    expect(classifyTwoFactorError(refusal('error.api.invite.archived', 401)).type).toBe('expired');
  });

  it('classifyTwoFactorError keeps the message of an error that is not about the invitation', () => {
    const classified = classifyTwoFactorError(refusal('error.internal', 500));
    expect(classified.message).toBe('Operator detail');
    expect(getUserFriendlyErrorMessage(classified)).toBe('Operator detail');
  });
});
