import { PassflowError } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import {
  approvalErrorFrom,
  authErrorFrom,
  emailCodeErrorMessage,
  federatedStartErrorMessage,
  newPasswordErrorMessage,
  passwordlessCompleteErrorMessage,
  serverMessageFor,
  ssoStartErrorMessage,
} from '../auth-error';
import { classifyTwoFactorError, getUserFriendlyErrorMessage, isTerminalTwoFactorError } from '../classify-two-factor-error';

const text = "This sign-in can't be finished here. Go back to the app and start again.";

describe.each([
  ['error.app.inactive', 400],
  ['error.app.parent.mismatch', 403],
])('%s: no sign-in can be finished on this page', (id, status) => {
  const error = new PassflowError({ id, message: 'Operator detail', status, location: '', time: '' });

  it('is a form error on every flow and operation: it marks no field and offers no new start on the same page', () => {
    for (const flow of ['sign-in', 'sign-up'] as const) {
      for (const operation of ['password', 'passwordless', 'passkey', 'security-key', 'google-native'] as const) {
        expect(authErrorFrom(error, flow, operation)).toEqual({ message: text, scope: 'form' });
      }
    }
  });

  it.each<[string, (error: unknown) => string | null]>([
    ['serverMessageFor, as on the forgot-password form', serverMessageFor],
    ['emailCodeErrorMessage', emailCodeErrorMessage],
    ['newPasswordErrorMessage', newPasswordErrorMessage],
    ['passwordlessCompleteErrorMessage', passwordlessCompleteErrorMessage],
    ['ssoStartErrorMessage', ssoStartErrorMessage],
    ['federatedStartErrorMessage', federatedStartErrorMessage],
  ])('%s', (_name, messageOf) => {
    expect(messageOf(error)).toBe(text);
  });

  it('approvalErrorFrom, with nothing more to do on the screen', () => {
    expect(approvalErrorFrom(error)).toEqual({ message: text, terminal: true });
  });

  it('ends the second factor', () => {
    const classified = classifyTwoFactorError(error);
    expect(isTerminalTwoFactorError(classified.type)).toBe(true);
    expect(getUserFriendlyErrorMessage(classified)).toBe(text);
  });
});
