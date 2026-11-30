import {
  ENTERPRISE_CONNECTION_AMBIGUOUS_ERROR_ID,
  ENTERPRISE_EMAIL_INVALID_ERROR_ID,
  ENTERPRISE_NO_CONNECTION_ERROR_ID,
  ENTERPRISE_START_INPUT_ERROR_ID,
  PassflowError,
  SERVICE_UNAVAILABLE_ERROR_ID,
  SERVICE_UNAVAILABLE_MESSAGE,
} from '@passflow/core';
import { describe, expect, it } from 'vitest';
import {
  enterpriseConnectionAmbiguousMessage,
  enterpriseContinueLabel,
  enterpriseEmailInvalidMessage,
  enterpriseEmailLabel,
  enterpriseEmailStepSubtitle,
  enterpriseEmailStepTitle,
  enterpriseErrorMessage,
  enterpriseNotAvailableMessage,
  enterprisePickerListLabel,
  enterprisePickerTitle,
  enterpriseSsoFailedMessage,
  enterpriseStartInputMessage,
  enterpriseUseDifferentEmailLabel,
  twoFactorBackToSignInLabel,
} from '@/utils/auth-error';
import { hasEnterpriseConnections } from '@/utils/enterprise-connections';

const serverError = (id: string, status = 400) =>
  new PassflowError({ id, message: 'Server text', status, location: '', time: '' });

describe('SSO copy', () => {
  it.each([
    ['the invalid email message', enterpriseEmailInvalidMessage, 'Enter a valid email address.'],
    ['the not available message', enterpriseNotAvailableMessage, "SSO isn't set up for this email."],
    [
      'the ambiguous connection message',
      enterpriseConnectionAmbiguousMessage,
      'More than one SSO connection matches this email. Enter your email again and choose one.',
    ],
    ['the start input message', enterpriseStartInputMessage, "We couldn't start SSO sign-in. Try again."],
    ['the generic failure message', enterpriseSsoFailedMessage, "We couldn't start SSO sign-in. Try again later."],
    ['the email step title', enterpriseEmailStepTitle, 'Sign In with SSO'],
    ['the email step subtitle', enterpriseEmailStepSubtitle, 'Enter your work email to continue'],
    ['the email field label', enterpriseEmailLabel, 'Email'],
    ['the submit label', enterpriseContinueLabel, 'Continue'],
    ['the picker title', enterprisePickerTitle, 'Choose how to sign in'],
    ['the way back to the email step', enterpriseUseDifferentEmailLabel, 'Use a different email'],
    ['the way back to the form', twoFactorBackToSignInLabel, 'Back to sign in'],
  ])('%s is the agreed text', (_name, actual, expected) => {
    expect(actual).toBe(expected);
  });

  it('names the picker list for assistive technology', () => {
    expect(enterprisePickerListLabel.trim()).not.toBe('');
  });
});

describe('enterpriseErrorMessage (REQ-8)', () => {
  it.each([
    ['ENTERPRISE_EMAIL_INVALID_ERROR_ID', ENTERPRISE_EMAIL_INVALID_ERROR_ID, enterpriseEmailInvalidMessage],
    ['ENTERPRISE_NO_CONNECTION_ERROR_ID', ENTERPRISE_NO_CONNECTION_ERROR_ID, enterpriseNotAvailableMessage],
    [
      'ENTERPRISE_CONNECTION_AMBIGUOUS_ERROR_ID',
      ENTERPRISE_CONNECTION_AMBIGUOUS_ERROR_ID,
      enterpriseConnectionAmbiguousMessage,
    ],
    ['ENTERPRISE_START_INPUT_ERROR_ID', ENTERPRISE_START_INPUT_ERROR_ID, enterpriseStartInputMessage],
  ])('maps %s to its fixed copy, not the server text', (_name, id, message) => {
    expect(enterpriseErrorMessage(serverError(id))).toBe(message);
  });

  it('maps a raw 429 to the generic SSO failure', () => {
    const rateLimited = Object.assign(new Error('Request failed with status code 429'), {
      response: { status: 429, data: {} },
    });

    expect(enterpriseErrorMessage(rateLimited)).toBe(enterpriseSsoFailedMessage);
  });

  it('maps an unknown error id to the generic SSO failure', () => {
    expect(enterpriseErrorMessage(serverError('error.api.enterprise.something_else', 500))).toBe(enterpriseSsoFailedMessage);
  });

  it.each([
    ['a network failure', new Error('Network Error')],
    ['a thrown string', 'boom'],
    ['undefined', undefined],
    ['null', null],
  ])('maps %s to the generic SSO failure', (_name, error) => {
    expect(enterpriseErrorMessage(error)).toBe(enterpriseSsoFailedMessage);
  });

  it("maps the service-unavailable id to core's own message", () => {
    expect(enterpriseErrorMessage(serverError(SERVICE_UNAVAILABLE_ERROR_ID, 503))).toBe(SERVICE_UNAVAILABLE_MESSAGE);
  });
});

describe('hasEnterpriseConnections (REQ-7)', () => {
  type Settings = Parameters<typeof hasEnterpriseConnections>[0];
  const settings = (value: object) => value as Settings;

  it('is false when the settings are not loaded', () => {
    expect(hasEnterpriseConnections(null)).toBe(false);
    expect(hasEnterpriseConnections(undefined)).toBe(false);
  });

  it('is false when the settings carry no connections', () => {
    expect(hasEnterpriseConnections(settings({ auth_strategies: [] }))).toBe(false);
  });

  it('is false when the connections array is empty', () => {
    expect(hasEnterpriseConnections(settings({ connections: [] }))).toBe(false);
  });

  it('is true with one connection', () => {
    expect(hasEnterpriseConnections(settings({ connections: [{ id: 'okta-1', name: 'Acme Okta', provider: 'oidc' }] }))).toBe(
      true,
    );
  });

  it('is true with several connections', () => {
    expect(
      hasEnterpriseConnections(
        settings({
          connections: [
            { id: 'okta-1', name: 'Acme Okta', provider: 'oidc' },
            { id: 'entra-2', name: 'Acme Entra ID', provider: 'saml' },
          ],
        }),
      ),
    ).toBe(true);
  });
});
