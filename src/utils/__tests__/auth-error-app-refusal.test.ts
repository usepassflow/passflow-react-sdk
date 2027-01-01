import { PassflowError } from '@passflow/core';
import { expect, it } from 'vitest';
import { federatedStartErrorMessage, passwordlessCompleteErrorMessage } from '../auth-error';

const gate = 'error.api.login_gate.refused';
const hook = 'error.api.hook.denied';
const defaultGate = "You don't have access to this app.";
const defaultHook = 'This sign-in was refused.';
const explanation = 'Ask your team to add you to this app.';

it.each([
  [gate, `  ${explanation}  `, explanation],
  [gate, '  ', defaultGate],
  [gate, undefined, defaultGate],
  [hook, `  ${explanation}  `, explanation],
  [hook, '  ', defaultHook],
  [hook, undefined, defaultHook],
] as const)('REQ-3 REQ-4 %s with message %j has the right passwordless and federated copy', (id, message, expected) => {
  const fields = { id, status: 403, location: '', time: '' };
  const error = message === undefined ? fields : new PassflowError({ ...fields, message });

  expect(passwordlessCompleteErrorMessage(error)).toBe(expected);
  expect(federatedStartErrorMessage(error)).toBe(expected);
});
