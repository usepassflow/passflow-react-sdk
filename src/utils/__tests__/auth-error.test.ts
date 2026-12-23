import { describe, expect, it } from 'vitest';
import {
  authErrorFor,
  authErrorFrom,
  authRedirectErrorFrom,
  authRedirectErrorMessage,
  enrollmentFailureFrom,
  serverMessageFor,
} from '../auth-error';

describe('a refused SSO sign-in in the redirect', () => {
  it.each([
    ['error.federated.connection.unavailable', 'This sign-in method is not available. Try again later.'],
    ['error.federated.connection.upstream_refused', 'Your identity provider refused the sign-in.'],
    ['error.federated.connection.token_invalid', 'The answer from your identity provider could not be verified.'],
    ['error.federated.connection.email_not_verified', 'Your identity provider has not verified your email address.'],
    ['error.federated.connection.identity_mismatch', 'This account is linked to another sign-in connection.'],
    ['error.federated.connection.reauthentication_required', 'Your identity provider did not ask you to sign in again.'],
  ])('shows the server text for %s', (id, message) => {
    expect(authRedirectErrorFrom(id, message)).toBe(message);
  });

  it('keeps the generic copy for an id it does not know', () => {
    expect(authRedirectErrorFrom('error.federated.connection.something_new', 'Operator detail')).toBe(authRedirectErrorMessage);
  });

  it('keeps the generic copy when a known id comes with no text', () => {
    expect(authRedirectErrorFrom('error.federated.connection.email_not_verified', '  ')).toBe(authRedirectErrorMessage);
    expect(authRedirectErrorFrom('error.federated.connection.email_not_verified', null)).toBe(authRedirectErrorMessage);
  });
});

describe('authErrorFor', () => {
  it('scopes bad password sign-in to credentials', () => {
    expect(authErrorFor('sign-in', 'password')).toEqual({
      message: "We couldn't sign you in. Check your details and try again.",
      scope: 'credentials',
    });
  });

  it('keeps passwordless and registration failures at form scope', () => {
    expect(authErrorFor('sign-in', 'passwordless').scope).toBe('form');
    expect(authErrorFor('sign-up', 'password').scope).toBe('form');
    expect(authErrorFor('sign-up', 'passkey').message).not.toMatch(/status code|request failed|exception/i);
  });
});

describe.each([
  ['sign-in', "We couldn't complete security key sign-in. Try again or use another sign-in method."],
  ['sign-up', "We couldn't create your account with a security key. Try again or choose another method."],
] as const)('REQ-2 security-key errors on %s', (flow, message) => {
  it.each([
    new Error('Security key operation was not completed'),
    { status: 403, id: 'error.api.passkey.app.not.support.non.discoverable.passkey', message: 'Private diagnostics' },
    { status: 409, id: 'error.passkey.user.id.is.already.registered', message: 'Private diagnostics' },
    { status: 400, id: 'error.passkey.security_key.assertion.invalid', message: 'Private diagnostics' },
    { status: 403, id: 'error.passkey.security_key.user_verification.required', message: 'Private diagnostics' },
  ])('uses safe form copy for %j', (error) => {
    expect(authErrorFrom(error, flow, 'security-key')).toEqual({ message, scope: 'form' });
  });
});

describe('an app that takes invited people only', () => {
  const id = 'error.app.registration.by.invitation.only';
  const message = 'You need an invitation to create an account in this app.';

  it.each(['password', 'passwordless', 'passkey', 'security-key', 'google-native'] as const)(
    'says so on a refused %s sign-up',
    (type) => {
      const refused = { id, message: 'registration is allowed by invitation only', status: 403 };
      expect(authErrorFrom(refused, 'sign-up', type)).toEqual({ message, scope: 'form' });
    },
  );

  it('says so on a refused provider sign-in in the redirect', () => {
    expect(authRedirectErrorFrom(id, 'registration is allowed by invitation only')).toBe(message);
  });
});

describe('paused app', () => {
  const pausedMessage = 'Sign-ins to this app are paused. Please contact the app’s owner.';
  const paused = { id: 'error.api.plan.upgrade_required', message: pausedMessage, status: 403 };

  it("shows the server's message for a paused app", () => {
    expect(serverMessageFor(paused)).toBe(pausedMessage);
  });

  it('shows it on a failed sign-in', () => {
    expect(authErrorFrom(paused, 'sign-in', 'password')).toEqual({ message: pausedMessage, scope: 'form' });
  });
});

describe('second-factor error classification', () => {
  const message = 'Second factor refused';
  const classify = (id: string, status: number) => enrollmentFailureFrom({ id, message, status });

  it('classifies a wrong passkey like a wrong code, not an ended sign-in', () => {
    const wrongPasskey = classify('error.2fa.verify.fail.error', 401);
    expect(wrongPasskey).toEqual(classify('error.api.request.2fa_code.invalid', 401));
    expect(wrongPasskey).not.toEqual(classify('error.tfa.token.invalid', 401));
  });

  it('distinguishes an unknown 401 and a rate-limited 429 from a retryable error', () => {
    const id = 'error.unknown';
    const expired = classify(id, 401);
    const limited = classify(id, 429);
    const retryable = classify(id, 500);
    expect(expired).not.toEqual(limited);
    expect(expired).not.toEqual(retryable);
    expect(limited).not.toEqual(retryable);
  });
});
