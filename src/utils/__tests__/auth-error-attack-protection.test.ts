import {
  ANTI_BOT_FAILED_ERROR_ID,
  ANTI_BOT_PROVIDER_FAILED_ERROR_ID,
  ANTI_BOT_PROVIDER_MISSING_ERROR_ID,
  ANTI_BOT_REQUIRED_ERROR_ID,
  PassflowAntiBotChallengeError,
  PassflowError,
  SIGN_IN_REFUSED_ERROR_ID,
} from '@passflow/core';
import { describe, expect, it } from 'vitest';
import {
  antiBotErrorMessageFrom,
  authErrorFrom,
  authRedirectErrorFrom,
  emailCodeErrorMessage,
  enterpriseErrorMessage,
  invitationJoinErrorFrom,
  passwordlessCompleteErrorMessage,
} from '../auth-error';

// R2: a second refusal of a forced check rejects with PassflowAntiBotChallengeError; the screens show
// the anti-bot copy. R5: error.api.sign_in.refused shows the server's message.
const antiBotCopy = 'We could not confirm you are human. Try again.';
const refusedCopy = 'We could not sign you in from this network. Contact support.';
const flows = ['sign-in', 'sign-up'] as const;
const operations = ['password', 'passwordless', 'passkey'] as const;

const challenge = (id: string) =>
  new PassflowAntiBotChallengeError(
    { id, message: 'Anti-bot check failed', status: 403, location: '/auth/register', time: '' },
    { provider: 'turnstile', site_key: 'forced-site-key' },
  );
const coreError = (id: string, message = 'Anti-bot provider error', status = 0) =>
  new PassflowError({ id, message, status, location: '', time: '' });
const refused = (message = refusedCopy) => coreError(SIGN_IN_REFUSED_ERROR_ID, message, 403);

describe('a second refusal of a forced check', () => {
  const errors = [
    ['PassflowAntiBotChallengeError (required)', challenge(ANTI_BOT_REQUIRED_ERROR_ID)],
    ['PassflowAntiBotChallengeError (failed)', challenge(ANTI_BOT_FAILED_ERROR_ID)],
    ['provider_missing', coreError(ANTI_BOT_PROVIDER_MISSING_ERROR_ID)],
    ['provider_failed', coreError(ANTI_BOT_PROVIDER_FAILED_ERROR_ID)],
  ] as const;

  it.each(errors)('%s is recognised as the anti-bot error', (_, error) => {
    expect(antiBotErrorMessageFrom(error)).toBe(antiBotCopy);
  });

  it.each(errors)('%s shows the anti-bot copy as a form error on every sign-in and sign-up method', (_, error) => {
    for (const flow of flows) {
      for (const operation of operations) {
        expect(authErrorFrom(error, flow, operation)).toEqual({ message: antiBotCopy, scope: 'form' });
      }
    }
  });

  it.each(errors)('%s shows the anti-bot copy on the email-code and enterprise screens', (_, error) => {
    expect(emailCodeErrorMessage(error)).toBe(antiBotCopy);
    expect(enterpriseErrorMessage(error)).toBe(antiBotCopy);
  });
});

describe('a sign-in refused by attack protection', () => {
  it.each(operations)("shows the server's message on sign-up (%s)", (operation) => {
    expect(authErrorFrom(refused(), 'sign-up', operation)).toEqual({ message: refusedCopy, scope: 'form' });
  });

  it.each(['passwordless', 'passkey'] as const)("shows the server's message on sign-in (%s)", (operation) => {
    expect(authErrorFrom(refused(), 'sign-in', operation)).toEqual({ message: refusedCopy, scope: 'form' });
  });

  it("shows the server's message from a federated callback redirect", () => {
    expect(authRedirectErrorFrom(SIGN_IN_REFUSED_ERROR_ID, refusedCopy)).toBe(refusedCopy);
  });

  it("shows the server's message on the email-code, invitation, passwordless-verify and enterprise screens", () => {
    expect(emailCodeErrorMessage(refused())).toBe(refusedCopy);
    expect(invitationJoinErrorFrom(refused())).toBe(refusedCopy);
    expect(passwordlessCompleteErrorMessage(refused())).toBe(refusedCopy);
    expect(enterpriseErrorMessage(refused())).toBe(refusedCopy);
  });

  it('falls back to fixed copy, never a blank message, when the server sends no text', () => {
    const blank = refused('   ');
    for (const operation of operations) {
      const { message } = authErrorFrom(blank, 'sign-up', operation);
      expect(message.trim()).not.toBe('');
      expect(message).not.toBe('   ');
    }
    expect(authRedirectErrorFrom(SIGN_IN_REFUSED_ERROR_ID, '  ').trim()).not.toBe('');
  });

  it('keeps the credentials copy for a wrong-password 401 on password sign-in', () => {
    const wrongPassword = coreError('error.api.request.credentials.invalid', 'invalid credentials', 401);
    expect(authErrorFrom(wrongPassword, 'sign-in', 'password')).toEqual({
      message: "We couldn't sign you in. Check your details and try again.",
      scope: 'credentials',
    });
  });
});
