import { UpgradeTransportError } from '@passflow/core';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FACTOR_LABELS,
  type ToDialogStateInput,
  toDialogState,
  type UpgradeDialogCodeNotice,
  type UpgradeFactorType,
  upgradeCodeNoticeText,
  upgradeResendErrorMessage,
} from '@/components/ui/upgrade-dialog';
import { twoFactorSignInMethodLabels } from '@/utils/auth-error';
import { toDialogFactors, UPGRADE_FACTOR_CODE_CONTRACTS, upgradeRateLimitedMessage } from '../state-mapping';

const codeLength = (type: 'totp' | 'email_otp' | 'sms_otp' | 'recovery_codes') => {
  const [factor] = toDialogFactors([{ type, input: 'code' }]);
  return factor?.input === 'code' ? factor.code.maxLength : undefined;
};

describe('step-up code contracts', () => {
  it('lets an authenticator code be eight digits', () => {
    expect(codeLength('totp')).toBe(8);
    expect(UPGRADE_FACTOR_CODE_CONTRACTS.totp.maxLength).toBe(8);
  });

  it('keeps emailed and texted codes at six digits', () => {
    expect(codeLength('email_otp')).toBe(6);
    expect(codeLength('sms_otp')).toBe(6);
  });

  it('keeps every one-time code numeric', () => {
    for (const type of ['totp', 'email_otp', 'sms_otp'] as const) {
      expect(UPGRADE_FACTOR_CODE_CONTRACTS[type]).toMatchObject({
        inputMode: 'numeric',
        autoComplete: 'one-time-code',
      });
    }
  });

  it('caps a recovery code at the server maximum of sixteen', () => {
    expect(codeLength('recovery_codes')).toBe(16);
  });
});

describe('step-up rate-limit message', () => {
  it.each([
    [1, '1 second'],
    [45, '45 seconds'],
    [59, '59 seconds'],
    [60, '1 minute'],
    [61, '2 minutes'],
    [90, '2 minutes'],
    [900, '15 minutes'],
    [3599, '1 hour'],
    [3600, '1 hour'],
    [3601, '2 hours'],
    [86399, '1 day'],
    [86400, '1 day'],
    [172800, '2 days'],
    [172801, '3 days'],
  ])('names a %i-second wait as %s', (retryAfter, wait) => {
    expect(upgradeRateLimitedMessage(retryAfter, 'server text')).toBe(`Too many attempts. Try again in ${wait}.`);
  });

  it("uses the server's text when it names no wait", () => {
    expect(upgradeRateLimitedMessage(undefined, 'Slow down.')).toBe('Slow down.');
    expect(upgradeRateLimitedMessage(undefined, undefined)).toBe('Too many attempts. Try again later.');
  });
});

const destination = 'j***@e***.com';

// REQ-4, REQ-6
const notices: Array<[UpgradeDialogCodeNotice, string | null]> = [
  [{ kind: 'sent', sentTo: destination }, `Code sent to ${destination}`],
  [{ kind: 'sent' }, 'Code sent'],
  [{ kind: 'sending', sentTo: destination }, `Code sent to ${destination}`],
  [{ kind: 'sending' }, 'Code sent'],
  [{ kind: 'requesting' }, null],
  [{ kind: 'resent', sentTo: destination }, `New code sent to ${destination}`],
  [{ kind: 'resent' }, 'New code sent'],
  [{ kind: 'unchanged' }, 'Your code is still on its way'],
];

it.each(notices)('maps notice %j to %s', (notice, copy) => {
  expect(upgradeCodeNoticeText(notice)).toBe(copy);
});

// REQ-7
describe('resend refusal copy', () => {
  it('uses the retry wait in preference to the server message', () => {
    const error = new UpgradeTransportError({ kind: 'rate_limited', status: 429, message: 'Slow down.', retryAfter: 90 });
    expect(upgradeResendErrorMessage(error)).toBe('Too many attempts. Try again in 2 minutes.');
  });

  it('uses the server message for a rate limit without a wait', () => {
    const error = new UpgradeTransportError({ kind: 'rate_limited', status: 429, message: 'Slow down.' });
    expect(upgradeResendErrorMessage(error)).toBe('Slow down.');
  });

  it.each([new UpgradeTransportError({ kind: 'network', message: 'Connection lost' }), new Error('Internal error'), null])(
    'uses generic copy for a non-rate-limit rejection (%s)',
    (error) => {
      expect(upgradeResendErrorMessage(error)).toBe("We couldn't send a new code. Try again later.");
    },
  );
});

const factorTypes = ['totp', 'passkey', 'recovery_codes', 'email_otp', 'sms_otp'] as const;
const wrongCode = 'That code was not accepted. Try again.';

const challengeInput = (selected: UpgradeFactorType, previousError?: Error) =>
  ({
    prompt: {
      challenge: { status: 403, acrValues: '2', requiredLevel: 2 },
      factors: factorTypes.map((type) => ({ type, input: type === 'passkey' ? ('none' as const) : ('code' as const) })),
      previousError,
    },
    outcome: null,
    ui: { selected, busy: false, showAlternatives: false, codeSent: null },
    handlers: {
      onSelectFactor: vi.fn(),
      onToggleAlternatives: vi.fn(),
      onSubmit: vi.fn(),
      onCancel: vi.fn(),
      onDismiss: vi.fn(),
    },
  }) satisfies ToDialogStateInput;

const mapChallenge = (input: ToDialogStateInput) => {
  const state = toDialogState(input);
  if (state?.kind !== 'challenge') throw new Error('Expected a challenge state');
  return state;
};

// REQ-4, REQ-5, REQ-7
describe('mapping a delivery-code challenge', () => {
  it.each([
    ['sent', { kind: 'sent', sentTo: destination }],
    ['sending', { kind: 'sending', sentTo: destination }],
    ['requesting', { kind: 'requesting' }],
    ['resent', { kind: 'resent', sentTo: destination }],
    ['unchanged', { kind: 'unchanged' }],
  ] as const)('projects matching %s metadata onto the active factor', (phase, expected) => {
    const input = challengeInput('email_otp');
    const codeSent = { factor: 'email_otp' as const, sentTo: destination, phase };
    expect(mapChallenge({ ...input, ui: { ...input.ui, codeSent } }).codeNotice).toEqual(expected);
  });

  it('does not show a note when metadata is absent or is for another factor', () => {
    const input = challengeInput('sms_otp');
    expect(mapChallenge(input).codeNotice).toBeUndefined();
    expect(
      mapChallenge({
        ...input,
        ui: { ...input.ui, codeSent: { factor: 'email_otp', sentTo: destination, phase: 'sent' } },
      }).codeNotice,
    ).toBeUndefined();
  });

  it.each(['email_otp', 'sms_otp'] as const)('forwards resend with the selected %s factor', (selected) => {
    const input = challengeInput(selected);
    const requested: UpgradeFactorType[] = [];
    const onResend = (factor: UpgradeFactorType) => {
      requested.push(factor);
    };
    expect(mapChallenge(input).onResend).toBeUndefined();
    const view = mapChallenge({ ...input, handlers: { ...input.handlers, onResend } });
    expect(requested).toEqual([]);
    expect(view.onResend).toBeTypeOf('function');
    view.onResend?.();
    expect(requested).toEqual([selected]);
  });

  it.each(['totp', 'recovery_codes', 'passkey'] as const)('omits resend for %s even with a handler', (selected) => {
    const input = challengeInput(selected);
    expect(mapChallenge({ ...input, handlers: { ...input.handlers, onResend: vi.fn() } }).onResend).toBeUndefined();
  });

  it('shows the resend error ahead of the previous answer error', () => {
    const input = challengeInput('email_otp', new UpgradeTransportError({ kind: 'wrong_code', message: wrongCode }));
    expect(mapChallenge(input).error).toBe(wrongCode);
    const resendError = 'Wait before asking for another code.';
    expect(mapChallenge({ ...input, ui: { ...input.ui, resendError } }).error).toBe(resendError);
  });

  it.each([
    ['totp', 'Authenticator app'],
    ['passkey', 'Passkey'],
    ['recovery_codes', 'Recovery code'],
    ['email_otp', 'Email code'],
    ['sms_otp', 'Text message code'],
  ] as const)('uses the sign-in label for %s', (factor, label) => {
    expect(DEFAULT_FACTOR_LABELS[factor].label).toBe(label);
    expect(DEFAULT_FACTOR_LABELS[factor].label).toBe(twoFactorSignInMethodLabels[factor]);
  });
});
