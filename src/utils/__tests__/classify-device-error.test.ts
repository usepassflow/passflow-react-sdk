import { describe, expect, it } from 'vitest';
import type { DeviceErrorType } from '@/types/device-errors';
import { classifyDeviceError, DeviceApiError, deviceErrorOfType } from '@/utils/classify-device-error';

/**
 * Only login_gate_refused and hook_denied can show a server description.
 * Other reasons and browser failures use SDK copy, not technical diagnostics.
 */

/** The real string a real user saw on the old screen. The regression that started this. */
const CHROME_RESIDENT_CREDENTIAL_ERROR =
  "Resident credentials or empty 'allowCredentials' lists are not supported at this time.";

const domException = (name: string, message = ''): DOMException => {
  // jsdom has DOMException; construct via it so `name` behaves like the real thing.
  return new DOMException(message, name);
};

describe('classifyDeviceError — WebAuthn failures', () => {
  it('maps the Chrome resident-credential string to plain copy, never echoing it', () => {
    // The exact case from the bug report: Chrome's internal string for a
    // virtual/limited authenticator asked for a discoverable credential.
    const err = domException('NotSupportedError', CHROME_RESIDENT_CREDENTIAL_ERROR);

    const result = classifyDeviceError(err);

    expect(result.type).toBe('passkey_unsupported');
    expect(result.message).not.toContain('Resident credentials');
    expect(result.message).not.toContain('allowCredentials');
    expect(result.message).toBe(
      "This browser can't use a passkey for this sign-in. Open this page on another device, or go back to the service and start again.",
    );
    // The detail is kept — for the console, not the screen.
    expect(result.detail).toContain(CHROME_RESIDENT_CREDENTIAL_ERROR);
  });

  it('matches the resident-credential text even when the DOMException name changes', () => {
    // The name for this case is not stable across Chrome versions. The text
    // match is the belt to the name table's braces — this must not regress into
    // `generic` (which would still be safe copy, but the wrong advice).
    for (const name of ['NotAllowedError', 'UnknownError', 'SomeFutureError']) {
      const result = classifyDeviceError(domException(name, CHROME_RESIDENT_CREDENTIAL_ERROR));
      expect(result.type, `name=${name}`).toBe('passkey_unsupported');
    }
  });

  it('treats cancel / timeout / no-credential as one recoverable failure', () => {
    // The browser conflates these on purpose (so a page cannot probe which
    // passkeys a device holds), so our copy must not pretend to know which
    // happened — but it MUST offer a retry, because two of the three are transient.
    for (const name of ['NotAllowedError', 'AbortError', 'TimeoutError']) {
      const result = classifyDeviceError(domException(name, 'The operation either timed out or was not allowed.'));
      expect(result.type, `name=${name}`).toBe('passkey_failed');
      expect(result.isRecoverable, `name=${name}`).toBe(true);
    }
  });

  it('does not invite a retry when the authenticator can never succeed', () => {
    // Retrying an RP-ID misconfiguration forever is a worse experience than
    // being told to use another method.
    for (const name of ['NotSupportedError', 'InvalidStateError', 'SecurityError']) {
      const result = classifyDeviceError(domException(name, 'nope'));
      expect(result.type, `name=${name}`).toBe('passkey_unsupported');
      expect(result.isRecoverable, `name=${name}`).toBe(false);
    }
  });
});

describe('classifyDeviceError — server reasons', () => {
  const apiError = (reason: string, description: string, code = 'invalid_request', status = 400) =>
    new DeviceApiError({ reason, code, status, description });

  it('maps each stable reason to its own copy', () => {
    const cases: Array<[string, DeviceErrorType]> = [
      ['unknown_user_code', 'code_invalid'],
      ['invalid_user_code', 'code_invalid'],
      ['expired_user_code', 'code_expired'],
      ['already_approved', 'code_already_approved'],
      ['denied', 'code_declined'],
      ['too_many_attempts', 'too_many_attempts'],
      ['mode_disabled', 'mode_disabled'],
      ['error.request.challenge.unsupported.by.app', 'mode_disabled'],
      ['bad_credentials', 'bad_credentials'],
      ['blocked', 'account_blocked'],
      ['passkey_failed', 'passkey_failed'],
      ['unknown_client', 'app_unavailable'],
    ];

    for (const [reason, expected] of cases) {
      expect(classifyDeviceError(apiError(reason, 'operator detail')).type, reason).toBe(expected);
    }
  });

  it('keeps the SDK copy for a bad password even when the server description is friendly', () => {
    // Existing behavior: only gate and hook refusals can show a server description.
    const result = classifyDeviceError(apiError('bad_credentials', "That email or password isn't right."));
    expect(result.message).toBe('Wrong email or password.');
    // The server's copy is kept apart, in the detail.
    expect(result.detail).toContain("That email or password isn't right.");
  });

  // An omitted error_description reaches the classifier as an empty string.
  it.each([
    ['login_gate_refused', '  ', "You don't have access to this app."],
    ['login_gate_refused', '', "You don't have access to this app."],
    ['hook_denied', '  ', 'This sign-in was refused.'],
    ['hook_denied', '', 'This sign-in was refused.'],
  ] as const)('REQ-9 %s with description %j is terminal and uses the default text', (reason, description, message) => {
    const error = apiError(reason, description, 'access_denied', 403);
    expect(classifyDeviceError(error)).toMatchObject({ type: reason, message, isRecoverable: false });
  });

  it('falls back to generic for operator-facing failures', () => {
    // These have no `reason` mapping on purpose. The user cannot act on any of
    // them and must not be taught the vocabulary.
    const technical = [
      apiError('', 'csrf token missing or invalid', 'invalid_request', 403),
      apiError('', 'cross-origin request refused', 'invalid_request', 403),
      apiError('', 'invalid JSON body', 'invalid_request', 400),
      apiError('', 'auth flow manager is not wired', 'server_error', 500),
      apiError('', 'failed to store the passkey ceremony', 'server_error', 500),
    ];

    for (const err of technical) {
      const result = classifyDeviceError(err);
      expect(result.type, err.message).toBe('generic');
      expect(result.message).toBe('Something went wrong on our end. Refresh the page and try again.');
    }
  });
});

describe('classifyDeviceError — the invariant', () => {
  /**
   * The load-bearing test. Every technical string this flow can realistically
   * produce, thrown at the classifier, asserting that none of it reaches
   * `message`.
   *
   * If someone adds a branch that forwards a raw string, this fails — which is
   * the entire point of it existing.
   */
  const NASTY: readonly unknown[] = [
    domException('NotSupportedError', CHROME_RESIDENT_CREDENTIAL_ERROR),
    domException('NotAllowedError', 'The operation either timed out or was not allowed.'),
    domException('SecurityError', "The relying party ID is not a registrable domain suffix of, nor equal to 'localhost'."),
    domException('InvalidStateError', 'The authenticator was previously registered.'),
    new DeviceApiError({ reason: '', code: 'invalid_request', status: 403, description: 'csrf token missing or invalid' }),
    new DeviceApiError({ reason: '', code: 'server_error', status: 500, description: 'auth flow manager is not wired' }),
    new TypeError('Failed to fetch'),
    new Error('Unexpected token < in JSON at position 0'),
    'a bare string someone threw',
    null,
    undefined,
    { weird: 'object' },
  ];

  /**
   * Vocabulary that means the reader is a developer. If one of these turns up in
   * a user-facing sentence, the sentence is wrong.
   */
  const FORBIDDEN = [
    'allowCredentials',
    'Resident credentials',
    'relying party',
    'csrf',
    'JSON',
    'null',
    'undefined',
    'fetch',
    'auth flow manager',
    'DOMException',
    'Error:',
    'token',
    'origin',
    'authenticator',
  ];

  it('never lets a technical string become the user-facing message', () => {
    for (const err of NASTY) {
      const { message } = classifyDeviceError(err);
      expect(message.length, `empty copy for ${String(err)}`).toBeGreaterThan(0);

      for (const word of FORBIDDEN) {
        expect(
          message.toLowerCase(),
          `"${word}" leaked into user copy for input: ${String(err)} -> "${message}"`,
        ).not.toContain(word.toLowerCase());
      }
    }
  });

  it('always produces a complete sentence a person can read', () => {
    for (const err of NASTY) {
      const { message } = classifyDeviceError(err);
      // Starts like a sentence and ends like one. Cheap, but it is what catches
      // a raw identifier or a bare error code being passed through.
      expect(message[0], `"${message}"`).toBe(message[0]?.toUpperCase());
      expect(message.endsWith('.'), `"${message}" should end in a period`).toBe(true);
    }
  });

  it('keeps the technical detail for whoever is debugging', () => {
    // Demoted, not destroyed. The console and the bug report keep everything.
    const result = classifyDeviceError(domException('NotSupportedError', CHROME_RESIDENT_CREDENTIAL_ERROR));
    expect(result.detail).toBeDefined();
    expect(result.detail).toContain('NotSupportedError');
  });
});

describe('deviceErrorOfType', () => {
  it('produces the same copy as the classifier for a known type', () => {
    expect(deviceErrorOfType('mode_disabled').message).toBe(
      classifyDeviceError(
        new DeviceApiError({ reason: 'mode_disabled', code: 'unauthorized_client', status: 400, description: 'x' }),
      ).message,
    );
  });
});

describe('classifyDeviceError — the human check', () => {
  it.each([
    ['anti_bot_required', 'human_check_failed'],
    ['anti_bot_failed', 'human_check_failed'],
    ['anti_bot_unavailable', 'human_check_unavailable'],
  ] as const)('maps %s to its own copy, not the generic error', (reason, type) => {
    const result = classifyDeviceError(new DeviceApiError({ reason, code: 'access_denied', status: 403, description: 'x' }));

    expect(result.type).toBe(type);
    expect(result.message).toBe(deviceErrorOfType(type).message);
    expect(result.message).not.toBe(deviceErrorOfType('generic').message);
    expect(result.isRecoverable).toBe(true);
  });
});
