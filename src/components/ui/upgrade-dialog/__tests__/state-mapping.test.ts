import { PassflowOidcError, UpgradeTransportError } from '@passflow/core';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FACTOR_LABELS,
  dialogOutcomeFromError,
  type ToDialogStateInput,
  toDialogState,
  UPGRADE_NO_FACTOR_MESSAGE,
  UPGRADE_REDIRECT_FAILED_DETAIL,
  type UpgradeDialogCodeNotice,
  type UpgradeFactorCodeContract,
  type UpgradeFactorType,
  upgradeCodeNoticeText,
  upgradeResendErrorMessage,
} from '@/components/ui/upgrade-dialog';
import { setupErrorMessage, twoFactorSignInMethodLabels } from '@/utils/auth-error';
import { UpgradeRedirectFailedError } from '@/utils/upgrade-redirect';
import {
  toDialogFactors,
  UPGRADE_FACTOR_CODE_CONTRACTS,
  UPGRADE_UNSATISFIABLE_DETAIL,
  upgradeRateLimitedMessage,
} from '../state-mapping';

const codeContract = (type: 'totp' | 'email_otp' | 'sms_otp' | 'recovery_codes', totpDigits?: number) => {
  const [factor] = toDialogFactors([{ type, input: 'code' }], undefined, totpDigits);
  return factor?.input === 'code' ? factor.code : undefined;
};
const codeLength = (type: 'totp' | 'email_otp' | 'sms_otp' | 'recovery_codes', totpDigits?: number) =>
  codeContract(type, totpDigits)?.maxLength;

describe('step-up code contracts', () => {
  it('draws one box per digit of an authenticator code, as many as the server says', () => {
    expect(codeContract('totp', 8)).toMatchObject({ entry: 'boxes', maxLength: 8 });
    expect(codeContract('totp', 6)).toMatchObject({ entry: 'boxes', maxLength: 6 });
  });

  it('keeps an authenticator code of unknown length in a text field capped at eight', () => {
    expect(codeContract('totp')).toMatchObject({ entry: 'text', maxLength: 8, inputMode: 'numeric' });
    expect(UPGRADE_FACTOR_CODE_CONTRACTS.totp).toMatchObject({ entry: 'text', maxLength: 8 });
  });

  it('draws emailed and texted codes as six boxes', () => {
    for (const type of ['email_otp', 'sms_otp'] as const) {
      expect(codeContract(type)).toMatchObject({ entry: 'boxes', maxLength: 6 });
      expect(codeContract(type, 8)).toMatchObject({ entry: 'boxes', maxLength: 6 });
    }
  });

  it('still accepts a contract written before entry existed, as a text field', () => {
    const written: UpgradeFactorCodeContract = {
      maxLength: 6,
      inputMode: 'numeric',
      autoComplete: 'one-time-code',
      autoCapitalize: 'off',
    };
    expect(written.entry === 'boxes').toBe(false);
  });

  it('asks for a recovery code in a text field', () => {
    expect(codeContract('recovery_codes', 8)).toMatchObject({ entry: 'text', maxLength: 24 });
  });

  it('takes the authenticator digit count from the challenge', () => {
    const input = challengeInput('totp');
    const totpCode = (totpDigits?: number) => {
      const prompt = { ...input.prompt, challenge: { ...input.prompt.challenge, totpDigits } };
      const totp = mapChallenge({ ...input, prompt }).factors.find((factor) => factor.type === 'totp');
      return totp?.input === 'code' ? totp.code : undefined;
    };
    expect(totpCode(8)).toMatchObject({ entry: 'boxes', maxLength: 8 });
    expect(totpCode(6)).toMatchObject({ entry: 'boxes', maxLength: 6 });
    expect(totpCode()).toMatchObject({ entry: 'text', maxLength: 8 });
  });

  it('keeps every one-time code numeric', () => {
    for (const type of ['totp', 'email_otp', 'sms_otp'] as const) {
      expect(UPGRADE_FACTOR_CODE_CONTRACTS[type]).toMatchObject({
        inputMode: 'numeric',
        autoComplete: 'one-time-code',
      });
    }
  });

  it('takes the longest recovery code with its dashes, and more', () => {
    expect(codeLength('recovery_codes')).toBe(24);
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
const wrongCode = 'Wrong code. Try again.';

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

// REQ-4: a user with no factor that reaches the level gets a short message and Close, which cancels the step-up.
describe('mapping an open prompt with no factor', () => {
  const noFactorInput = () => {
    const input = challengeInput('totp');
    return { ...input, prompt: { ...input.prompt, factors: [] } } satisfies ToDialogStateInput;
  };

  it('shows the no-factor state with its message', () => {
    const state = toDialogState(noFactorInput());
    expect(state).toMatchObject({ kind: 'no-factor', message: UPGRADE_NO_FACTOR_MESSAGE });
    expect(UPGRADE_NO_FACTOR_MESSAGE).toBe('To continue, set up a second factor for your account first.');
  });

  it('closes by cancelling the pending step-up', () => {
    const input = noFactorInput();
    const state = toDialogState(input);
    if (state?.kind !== 'no-factor') throw new Error('Expected the no-factor state');
    state.onDismiss();
    expect(input.handlers.onCancel).toHaveBeenCalledTimes(1);
    expect(input.handlers.onDismiss).not.toHaveBeenCalled();
  });
});

// REQ-1: token-exchange (BFF) mode asks before it leaves for the hosted sign-in.
describe('mapping a step-up that continues on the hosted sign-in', () => {
  const redirectInput = (busy: boolean, withHandler = true) => {
    const input = challengeInput('totp');
    const onRedirect = vi.fn();
    return {
      onRedirect,
      input: {
        ...input,
        ui: { ...input.ui, redirect: { busy } },
        handlers: withHandler ? { ...input.handlers, onRedirect } : input.handlers,
      } satisfies ToDialogStateInput,
    };
  };

  it.each([false, true])('shows the redirect state, busy: %s', (busy) => {
    const state = toDialogState(redirectInput(busy).input);
    expect(state?.kind).toBe('redirect');
    if (state?.kind !== 'redirect') throw new Error('Expected the redirect state');
    expect(Boolean(state.busy)).toBe(busy);
  });

  it('Continue starts the redirect and Cancel cancels the step-up', () => {
    const { input, onRedirect } = redirectInput(false);
    const state = toDialogState(input);
    if (state?.kind !== 'redirect') throw new Error('Expected the redirect state');
    state.onContinue();
    expect(onRedirect).toHaveBeenCalledTimes(1);
    expect(input.handlers.onCancel).not.toHaveBeenCalled();
    state.onCancel();
    expect(input.handlers.onCancel).toHaveBeenCalledTimes(1);
  });

  it('offers no factor to choose', () => {
    expect(toDialogState(redirectInput(false).input)).not.toHaveProperty('factors');
  });

  it('without a redirect handler stays on the factor challenge', () => {
    expect(toDialogState(redirectInput(false, false).input)?.kind).toBe('challenge');
  });
});

// REQ-2: a redirect the app could not start ends the step-up as unavailable, not as a plain cancel.
describe('reading a redirect that did not start', () => {
  const cancelledWith = (cause?: unknown) =>
    Object.assign(new Error('The step-up was cancelled'), { name: 'UpgradeCancelledError', cause });

  it('carries the user-facing sentence', () => {
    expect(new UpgradeRedirectFailedError(new Error('settings unavailable')).message).toBe(UPGRADE_REDIRECT_FAILED_DETAIL);
    expect(UPGRADE_REDIRECT_FAILED_DETAIL).toBe("The sign-in page for extra verification can't be opened.");
    expect(UPGRADE_UNSATISFIABLE_DETAIL).toBe(
      "This action needs a security level that isn't set up for this account. Add a passkey on this device, or contact customer support.",
    );
  });

  it('says the app is not set up when that is why the redirect was refused', () => {
    const error = new UpgradeRedirectFailedError(new PassflowOidcError('CONFIDENTIAL_CLIENT', 'Operator detail'));
    expect(error.message).toBe(setupErrorMessage);
    expect(error.name).toBe('UpgradeRedirectFailedError');
    expect(dialogOutcomeFromError(cancelledWith(error))).toBe('unavailable');
  });

  it('maps a cancelled step-up caused by the failed redirect to unavailable', () => {
    expect(dialogOutcomeFromError(cancelledWith(new UpgradeRedirectFailedError(new Error('refused'))))).toBe('unavailable');
  });

  it('keeps a cancelled step-up with no such cause as cancelled', () => {
    expect(dialogOutcomeFromError(cancelledWith())).toBe('cancelled');
  });
});
