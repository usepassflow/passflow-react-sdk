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

// REGRESSION: code-send refusal under an unknown key dropped the 2FA challenge
describe('a code send refused under any key, naming the challenge', () => {
  const refused = { challenge_id: 'c1', suggested_method: 'sms', alternative_methods: ['email_otp', 'totp'] };
  const refusals: [string, number][] = [
    ['error.2fa.sms.quota.exceeded', 429],
    ['error.2fa.rate_limit_exceeded', 429],
    ['error.sms.credit.empty', 402],
    ['error.sms.country.not_allowed', 403],
    ['error.sms.project.spend_cap', 429],
    ['error.sms.project.daily_cap', 429],
    ['error.sms.number.invalid', 400],
    ['error.rate_limit.unavailable', 503],
  ];
  const named = (id: string, status: number, challenge: unknown) =>
    Object.assign(new PassflowError(body(id, status)), { challenge });

  it.each(refusals)('%s (%i) keeps the challenge, is not terminal, and says what the server said', (id, status) => {
    const error = classifyTwoFactorError(named(id, status, refused));
    expect(error).toMatchObject({ type: 'send_refused', isRecoverable: true, challenge: refused });
    expect(isTerminalTwoFactorError(error.type)).toBe(false);
    expect(getUserFriendlyErrorMessage(error)).toBe('Translated diagnostic');
  });

  it('the known refusals keep their own kinds and the challenge, through their core classes', () => {
    expect(classifyTwoFactorError(Object.assign(quota(), { challenge: refused }))).toMatchObject({
      type: 'sms_quota',
      challenge: refused,
    });
    expect(classifyTwoFactorError(Object.assign(sendLimit(5), { challenge: refused }))).toMatchObject({
      type: 'send_limited',
      challenge: refused,
    });
  });

  it.each([
    ['error.auth.flow.parent.expired', 400, 'expired'],
    ['error.api.unauthorized', 401, 'expired'],
    ['error.2fa.not_enabled', 400, 'not_enabled'],
  ])('%s (%i) naming the challenge still ends as %s', (id, status, type) => {
    const error = classifyTwoFactorError(named(id, status, refused));
    expect(error.type).toBe(type);
    expect(isTerminalTwoFactorError(error.type)).toBe(true);
    expect(error).not.toHaveProperty('challenge');
  });

  it.each(refusals)('%s (%i) without a challenge id is classified as before', (id, status) => {
    const bare = new PassflowError(body(id, status));
    for (const error of [bare, named(id, status, { challenge_id: '' }), named(id, status, { suggested_method: 'sms' })].map(
      classifyTwoFactorError,
    )) {
      expect(error.type).toBe(status === 429 ? 'rate_limited' : 'generic');
      expect(isTerminalTwoFactorError(error.type)).toBe(status === 429);
      expect(error).not.toHaveProperty('challenge');
    }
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
