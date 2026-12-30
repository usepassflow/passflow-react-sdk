import { describe, expect, it } from 'vitest';
import {
  accountExistsErrorFrom,
  authErrorFor,
  authErrorFrom,
  authRedirectErrorFrom,
  enrollmentFailureFrom,
  newPasswordErrorMessage,
  passwordlessCompleteErrorMessage,
  serverMessageFor,
} from '../auth-error';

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

const registeredId = 'error.passkey.user.id.is.already.registered';
const takenIds = [
  ['error.api.email.taken', 'An account with this email already exists.'],
  ['error.api.phone.taken', 'An account with this phone number already exists.'],
  ['error.api.username.taken', 'An account with this username already exists.'],
  ['error.api.username_phone_email.taken', 'An account with these details already exists.'],
] as const;

describe('accountExistsErrorFrom', () => {
  it.each(takenIds)('%s has its own copy, whatever was sent', (id, message) => {
    const error = { id, message: 'Private diagnostics', status: 409 };
    const expected = { message, scope: 'form', signInInstead: true };
    expect(accountExistsErrorFrom(error)).toEqual(expected);
    expect(accountExistsErrorFrom(error, { email: 'a@example.com', username: 'a' })).toEqual(expected);
  });

  it.each([
    [{ email: 'a@example.com' }, 'An account with this email already exists.'],
    [{ username: 'key-owner' }, 'An account with this username already exists.'],
    [{ phone: '+14155552671' }, 'An account with this phone number already exists.'],
    [{}, 'An account with these details already exists.'],
    [undefined, 'An account with these details already exists.'],
  ])('names the field that a registered passkey sign-up sent: %j', (sent, message) => {
    const error = { id: registeredId, message: 'Private diagnostics', status: 409 };
    expect(accountExistsErrorFrom(error, sent)).toEqual({ message, scope: 'form', signInInstead: true });
  });

  it('reads the body of a raw axios error', () => {
    const error = { response: { status: 409, data: { error: { id: 'error.api.email.taken', message: 'Private' } } } };
    expect(accountExistsErrorFrom(error)?.message).toBe('An account with this email already exists.');
  });

  it.each([new Error('failure'), { id: 'error.unlisted', status: 409 }, null])('is null for %j', (error) => {
    expect(accountExistsErrorFrom(error, { email: 'a@example.com' })).toBeNull();
  });
});

describe.each([...takenIds.map(([id]) => id), registeredId])('authErrorFrom for %s', (id) => {
  it.each(['password', 'passwordless', 'passkey', 'security-key', 'google-native'] as const)(
    'keeps the general %s sign-in copy',
    (operation) => {
      const error = { id, message: 'Private diagnostics', status: 409 };
      expect(authErrorFrom(error, 'sign-in', operation)).toEqual(authErrorFor('sign-in', operation));
    },
  );
});

describe('a passkey sign-up refused because of the typed email address', () => {
  it('answers an invalid address with the password sign-up copy', () => {
    const refused = { id: 'error.api.request.body.email.invalid', message: 'Private diagnostics', status: 400 };
    expect(authErrorFrom(refused, 'sign-up', 'passkey')).toEqual({
      message: "We couldn't create your account. Check the information you entered and try again.",
      scope: 'form',
    });
  });

  it('says that the invitation is for another address', () => {
    const refused = { id: 'error.api.invite.email.mismatch', message: 'Private diagnostics', status: 400 };
    expect(authErrorFrom(refused, 'sign-up', 'passkey')).toEqual({
      message: 'This invitation is for another email address. Open your invitation link again and use that address.',
      scope: 'form',
    });
  });

  it('keeps the passkey copy for any other refusal', () => {
    const refused = { id: 'error.unknown', message: 'Private diagnostics', status: 400 };
    expect(authErrorFrom(refused, 'sign-up', 'passkey')).toEqual(authErrorFor('sign-up', 'passkey'));
  });
});

describe('an address that needs its company login', () => {
  const id = 'error.company.login_required';
  const message = 'To use this email address, log in through your company.';
  const refused = { id, message: 'Server text', status: 403, connection_id: 'conn-1' };

  it.each(['password', 'passwordless', 'passkey', 'security-key', 'google-native'] as const)(
    'has our own text and the connection after a refused %s sign-up',
    (operation) => {
      expect(authErrorFrom(refused, 'sign-up', operation)).toEqual({ message, scope: 'form', connectionId: 'conn-1' });
    },
  );

  it('has the text alone when the answer names no connection', () => {
    expect(authErrorFrom({ ...refused, connection_id: undefined }, 'sign-in', 'password')).toEqual({ message, scope: 'form' });
  });

  it('takes no connection from any other refusal', () => {
    const other = { ...refused, id: 'error.registration.email.required' };
    expect(authErrorFrom(other, 'sign-up', 'password')).toEqual({ message: 'Server text', scope: 'form' });
  });

  it('has the same text on the screen of a code or a link', () => {
    expect(passwordlessCompleteErrorMessage(refused)).toBe(message);
  });
});

describe('a sign-in request that takes only one connection', () => {
  const refused = { id: 'error.auth.flow.connection.required', message: 'Server text', status: 403 };

  it.each(['password', 'passwordless', 'passkey', 'security-key', 'google-native'] as const)(
    "has the server's text and the connection after a refused %s sign-up",
    (operation) => {
      expect(authErrorFrom({ ...refused, connection_id: 'conn-1' }, 'sign-up', operation)).toEqual({
        message: 'Server text',
        scope: 'form',
        connectionId: 'conn-1',
      });
    },
  );

  it('has the text alone when the answer names no connection', () => {
    expect(authErrorFrom(refused, 'sign-in', 'password')).toEqual({ message: 'Server text', scope: 'form' });
  });
});

describe('an app that takes invited people only', () => {
  const id = 'error.app.registration.by.invitation.only';
  const message = 'You need an invitation to create an account here.';

  it.each(['password', 'passwordless', 'passkey', 'security-key', 'google-native'] as const)(
    'says so on a refused %s sign-up',
    (type) => {
      const refused = { id, message: 'registration is allowed by invitation only', status: 403 };
      expect(authErrorFrom(refused, 'sign-up', type)).toEqual({ message, scope: 'form' });
    },
  );

  it('says so on a refused provider sign-in in the redirect', () => {
    expect(authRedirectErrorFrom(id)).toBe(message);
  });

  it('asks to open the invitation again when it refuses a new password', () => {
    const refused = { id, message: 'registration is allowed by invitation only', status: 403 };
    expect(newPasswordErrorMessage(refused)).toBe(
      'You need an invitation to create an account here. If you have one, open it again in 15 minutes.',
    );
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
