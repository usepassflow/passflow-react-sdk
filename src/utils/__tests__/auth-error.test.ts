import { authErrorFor, authErrorFrom, enrollmentFailureFrom, serverMessageFor } from '../auth-error';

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

describe('REQ-8 REQ-14 second-factor error classification', () => {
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
