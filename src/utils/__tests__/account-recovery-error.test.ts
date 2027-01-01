import { PassflowError, PassflowSmsQuotaExceededError, SERVICE_UNAVAILABLE_MESSAGE } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import { accountRecoveryFailureFrom, hasNoAnswer, passkeyNotCreatedMessage } from '../account-recovery-error';

const raw = 'Raw server text';
const refusal = (id: string, status: number, message = raw) =>
  new PassflowError({ id, status, message, location: '/auth/recovery', time: '' });

const limited = (id: string, retryAfter?: number) => Object.assign(refusal(id, 429), { retryAfter });

describe('accountRecoveryFailureFrom', () => {
  it('ends the recovery when its session is over', () => {
    expect(accountRecoveryFailureFrom(refusal('error.recovery.session.ended', 401))).toEqual({ kind: 'ended' });
  });

  it('tells a half-finished recovery from any other 500', () => {
    expect(accountRecoveryFailureFrom(refusal('error.recovery.incomplete', 500))).toEqual({ kind: 'incomplete' });
  });

  it.each([
    ['a wrong proof', refusal('error.recovery.proof.invalid', 401), 'That code is wrong or no longer works.'],
    [
      'a way that is off',
      refusal('error.recovery.not_offered', 400),
      'This service does not offer this way to recover an account.',
    ],
    [
      'a passkey that checked nobody',
      refusal('error.recovery.passkey_not_verified', 400),
      'This passkey did not check that it is you. Create one that asks for your fingerprint, face or PIN.',
    ],
    ['a limit without a wait', limited('error.recovery.rate_limited'), 'Too many tries. Try again later.'],
    ['a limit with a wait', limited('error.recovery.rate_limited', 300), 'Too many tries. Try again in 5 minutes.'],
    ['a limit of a proxy', limited('error.recovery.failed'), 'Too many tries. Try again later.'],
    ['unavailable checks', refusal('error.rate_limit.unavailable', 503), 'Something went wrong. Try again later.'],
    [
      'no texts left',
      new PassflowSmsQuotaExceededError({
        id: 'error.2fa.sms.quota.exceeded',
        status: 429,
        message: raw,
        location: '',
        time: '',
      }),
      "You've reached this month's limit of text messages. Use another way if you have one, or contact the service.",
    ],
    ['a failed anti-bot check', refusal('error.api.anti_bot.failed', 403), 'We could not confirm you are human. Try again.'],
    [
      'an address of a company',
      refusal('error.company.login_required', 403),
      'To use this email address, log in through your company.',
    ],
    ['no connection', refusal('error.service.unavailable', 0), 'Check your connection and try again.'],
    ['a gateway answer', refusal('error.service.unavailable', 503), SERVICE_UNAVAILABLE_MESSAGE],
    [
      'a password from a data breach',
      refusal('password.reject.compromised', 400),
      'This password was found in a data breach. Choose another one.',
    ],
    [
      'a password against a rule',
      refusal('password.length.policy', 400),
      "This password doesn't meet the rules. Choose another one.",
    ],
    ['an app that may not ask', refusal('error.api.app.third_party.native_api', 403), 'Something went wrong. Try again later.'],
    ['an empty login', refusal('error.login.data.empty', 400), 'Something went wrong. Try again later.'],
    ['an expired code', refusal('error.otp.expired', 400, 'The code has expired.'), 'The code has expired.'],
    [
      'a server without account recovery',
      refusal('error.recovery.failed', 404),
      'This service does not offer this way to recover an account.',
    ],
    ['a 404 with an error ID', refusal('error.something.missing', 404), 'Something went wrong. Try again later.'],
    ['anything else', refusal('error.something.new', 400), 'Something went wrong. Try again later.'],
    ['an error of no known shape', new Error(raw), 'Something went wrong. Try again later.'],
  ])('has its own text for %s', (_name, error, text) => {
    expect(accountRecoveryFailureFrom(error)).toEqual({ kind: 'message', text });
  });
});

describe('hasNoAnswer', () => {
  it.each([
    ['no connection', refusal('error.service.unavailable', 0), true],
    ['a gateway answer', refusal('error.service.unavailable', 502), true],
    ['a timeout', refusal('error.recovery.failed', 0), true],
    ['a refused password', refusal('password.length.policy', 400), false],
    ['checks the server could not make', refusal('error.rate_limit.unavailable', 503), false],
    ['an ended session', refusal('error.recovery.session.ended', 401), false],
    ['a closed passkey prompt', new DOMException('closed', 'NotAllowedError'), false],
  ])('%s', (_name, error, expected) => {
    expect(hasNoAnswer(error)).toBe(expected);
  });
});

it('names the password only when it is on offer', () => {
  expect(passkeyNotCreatedMessage(true)).toBe(
    "The passkey wasn't created. It needs your fingerprint, face or PIN. Try again or set a password.",
  );
  expect(passkeyNotCreatedMessage(false)).toBe(
    "The passkey wasn't created. It needs your fingerprint, face or PIN. Try again, or use another device.",
  );
});
