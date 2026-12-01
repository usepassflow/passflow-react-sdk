import {
  PassflowError,
  PassflowSendLimitError,
  PassflowSmsQuotaExceededError,
  TWO_FACTOR_SEND_LIMIT_ERROR_ID,
  TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID,
} from '@passflow/core';
import { describe, expect, it } from 'vitest';
import {
  enrollmentFailureFrom,
  twoFactorCodeSentNote,
  twoFactorSendLimitedMessage,
  twoFactorSmsQuotaMessage,
} from '@/utils/auth-error';
import {
  classifyTwoFactorError,
  getUserFriendlyErrorMessage,
  isTerminalTwoFactorError,
} from '@/utils/classify-two-factor-error';

const body = (id: string, status: number) => ({ id, message: 'Translated diagnostic', status, location: '', time: '' });
const quota = () => new PassflowSmsQuotaExceededError(body(TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID, 429));
const sendLimit = (retryAfter?: number) => new PassflowSendLimitError(body(TWO_FACTOR_SEND_LIMIT_ERROR_ID, 429), retryAfter);

describe('send refusals of emailed and texted codes', () => {
  it('the text quota is its own kind, not the terminal rate limit', () => {
    expect(enrollmentFailureFrom(quota())).toBe('sms_quota');
    const error = classifyTwoFactorError(quota());
    expect(error.type).toBe('sms_quota');
    expect(isTerminalTwoFactorError(error.type)).toBe(false);
    expect(getUserFriendlyErrorMessage(error)).toBe(twoFactorSmsQuotaMessage);
  });

  it('the send limit carries when to try again and is not terminal', () => {
    expect(enrollmentFailureFrom(sendLimit(30))).toBe('send_limited');
    const error = classifyTwoFactorError(sendLimit(30));
    expect(error).toMatchObject({ type: 'send_limited', retryAfter: 30 });
    expect(isTerminalTwoFactorError(error.type)).toBe(false);
    expect(getUserFriendlyErrorMessage(error)).toBe('Too many codes were sent. Try again in 30 seconds.');
  });

  it('a send limit with no Retry-After says try again later', () => {
    const error = classifyTwoFactorError(sendLimit());
    expect(error).not.toHaveProperty('retryAfter');
    expect(getUserFriendlyErrorMessage(error)).toBe('Too many codes were sent. Try again later.');
  });

  it.each([
    [1, 'Too many codes were sent. Try again in 1 second.'],
    [119, 'Too many codes were sent. Try again in 119 seconds.'],
    [120, 'Too many codes were sent. Try again in 2 minutes.'],
    [3601, 'Too many codes were sent. Try again in 61 minutes.'],
    [0, 'Too many codes were sent. Try again later.'],
  ])('a wait of %i seconds reads "%s"', (seconds, copy) => {
    expect(twoFactorSendLimitedMessage(seconds)).toBe(copy);
  });

  it('any other 429 still ends the sign-in', () => {
    expect(classifyTwoFactorError(new PassflowError(body(TWO_FACTOR_SEND_LIMIT_ERROR_ID, 429))).type).toBe('rate_limited');
    expect(classifyTwoFactorError(new PassflowError(body('unknown', 429))).type).toBe('rate_limited');
  });

  it('a spent code asks for a new one instead of ending the sign-in', () => {
    const error = classifyTwoFactorError(new PassflowError(body('error.otp.expired', 401)));
    expect(error.type).toBe('code_expired');
    expect(isTerminalTwoFactorError(error.type)).toBe(false);
  });

  it('a wrong emailed or texted code is a wrong code', () => {
    expect(classifyTwoFactorError(new PassflowError(body('error.api.request.2fa_code.invalid', 401))).type).toBe(
      'invalid_code',
    );
  });

  it('keeps what the refusal says about the sign-in, and only with a challenge id', () => {
    const refused = { challenge_id: 'login', suggested_method: 'sms_otp', alternative_methods: ['totp', 'email_otp'] };
    expect(classifyTwoFactorError(Object.assign(quota(), { challenge: refused })).challenge).toEqual(refused);
    expect(classifyTwoFactorError(Object.assign(sendLimit(5), { challenge: refused })).challenge).toEqual(refused);
    // alternative_methods is left out when empty.
    expect(classifyTwoFactorError(Object.assign(quota(), { challenge: { challenge_id: 'login' } })).challenge).toEqual({
      challenge_id: 'login',
    });
    expect(classifyTwoFactorError(Object.assign(quota(), { challenge: { challenge_id: '' } }))).not.toHaveProperty('challenge');
    expect(classifyTwoFactorError(quota())).not.toHaveProperty('challenge');
  });
});

describe('twoFactorCodeSentNote', () => {
  it.each([
    ['j***@e***.com', 5, 'We sent a code to j***@e***.com. It expires in 5 minutes.'],
    ['***-***-1234', 1, 'We sent a code to ***-***-1234. It expires in 1 minute.'],
    ['j***@e***.com', undefined, 'We sent a code to j***@e***.com.'],
    [undefined, 3, 'We sent you a code. It expires in 3 minutes.'],
  ])('%s for %s minutes', (sentTo, minutes, copy) => {
    expect(twoFactorCodeSentNote(sentTo, minutes)).toBe(copy);
  });
});
