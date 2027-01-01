import { PassflowError } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import type { AuthFlow, AuthOperation } from '@/types';
import {
  authErrorFrom,
  authRedirectErrorFrom,
  emailCodeErrorMessage,
  isPasswordSavedError,
  newPasswordErrorMessage,
  passwordlessCompleteErrorMessage,
  passwordSavedRateLimitedMessage,
} from '../auth-error';

const id = 'error.api.rate_limited';
const serverText = 'Забагато запитів. Спробуйте пізніше.';
const fixedText = 'Too many requests. Try again later.';
const body = (errorId: string) => ({ id: errorId, message: serverText, status: 429, location: '', time: '' });
/** Core hands over the raw axios error of a 429 on a POST. */
const raw = (error: unknown) =>
  Object.assign(new Error('Request failed with status code 429'), {
    isAxiosError: true,
    response: { status: 429, data: { error } },
  });

const shapes = [
  ["core's error", new PassflowError(body(id)), serverText],
  ['a raw axios error', raw(body(id)), serverText],
  ['a raw axios error with a string for a body', raw('Slow down.'), fixedText],
] as const;

const operations = {
  'sign-in': { password: true, passwordless: true, passkey: true, 'security-key': true },
  'sign-up': { password: true, passwordless: true, passkey: true },
};
const attempts = Object.entries(operations).flatMap(([flow, names]) =>
  Object.keys(names).map((operation) => ({ flow: flow as AuthFlow, operation: operation as AuthOperation })),
);

describe.each(shapes)('too many requests, as %s', (_, error, message) => {
  it.each(attempts)('$flow with $operation says so, and does not blame the details', ({ flow, operation }) => {
    expect(authErrorFrom(error, flow, operation)).toEqual({ message, scope: 'form' });
  });

  it('a typed code or an opened link says so', () => {
    expect(emailCodeErrorMessage(error)).toBe(message);
    expect(passwordlessCompleteErrorMessage(error, true)).toBe(message);
    expect(passwordlessCompleteErrorMessage(error)).toBe(message);
  });

  it('a new password was not saved: the request was refused before it was read', () => {
    expect(isPasswordSavedError(error)).toBe(false);
    expect(newPasswordErrorMessage(error)).toBe(message);
  });
});

it('a refused emailed code after a new password still says the password was saved', () => {
  const error = raw(body('error.verification.code.rate_limited'));
  expect(isPasswordSavedError(error)).toBe(true);
  expect(newPasswordErrorMessage(error)).toBe(passwordSavedRateLimitedMessage);
});

it.each([
  ['the code exchange of a PKCE app', 'error.pkce.exchange'],
  ['any other step after the change', 'error.unlisted'],
])('a 429 of %s after a new password speaks of no code', (_, errorId) => {
  const error = new PassflowError(body(errorId));
  expect(isPasswordSavedError(error)).toBe(true);
  expect(newPasswordErrorMessage(error)).toBe(
    'Your password was saved. Wait a few minutes, then log in with your new password.',
  );
});

it('the limit of code and link starts shows the server text', () => {
  const error = raw(body('error.passwordless.rate_limited'));
  const flow = 'sign-in';
  const shown = authErrorFrom(error, flow, 'passwordless');
  expect(shown).toEqual({ message: serverText, scope: 'form' });
});

it.each([
  { text: fixedText, errorId: id },
  {
    text: 'Too many codes or links were requested. Wait a few minutes, then try again.',
    errorId: 'error.passwordless.rate_limited',
  },
])('$errorId in the address after a redirect has a fixed text', ({ text, errorId }) => {
  expect(authRedirectErrorFrom(errorId)).toBe(text);
});
