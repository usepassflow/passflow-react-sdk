import type { AppSettings } from '@passflow/core';
import { PassflowError, SERVICE_UNAVAILABLE_ERROR_ID, SERVICE_UNAVAILABLE_MESSAGE } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import { serverMessageFor, ssoLoginPageNotFoundMessage, ssoStartErrorMessage } from '../auth-error';
import { ssoOpenUrl } from '../hosted-target';
import { ssoOf } from '../sso';

const okta = { id: 'conn-okta', name: 'Okta', provider: 'oidc' };
const auth0 = { id: 'conn-auth0', name: 'Auth0', provider: 'auth0' };
const settings = (sso?: unknown) => ({ auth_strategies: [], ...(sso ? { sso } : {}) }) as unknown as AppSettings;
const nothing = { isEnabled: false, isOnly: false, connections: [] };

describe('ssoOf', () => {
  it.each([
    ['settings not loaded yet', null],
    ['no settings', undefined],
    ['a server without SSO', settings()],
    ['SSO turned off, whatever else it says', settings({ enabled: false, only: true, connections: [okta] })],
  ])('%s: nothing about SSO', (_name, value) => {
    expect(ssoOf(value)).toEqual(nothing);
  });

  it('gives the connections in the order of the server', () => {
    const sso = { enabled: true, only: false, connections: [okta, auth0] };
    expect(ssoOf(settings(sso))).toEqual({ isEnabled: true, isOnly: false, connections: [okta, auth0] });
  });

  it('says when SSO is the only way, and when only companies have connections', () => {
    expect(ssoOf(settings({ enabled: true, only: true, connections: [okta] }))).toMatchObject({
      isOnly: true,
      connections: [okta],
    });
    expect(ssoOf(settings({ enabled: true, only: false, connections: [] }))).toEqual({ ...nothing, isEnabled: true });
  });
});

describe('ssoOpenUrl', () => {
  const page = 'https://auth.example.com/web/sso/conn-okta';
  const place = (search: string) => ({ href: page + search, mount: '/web', signInPath: '/web/sso/conn-okta' });

  it.each(['', '/?appid=other&redirectto=x', '?user_state=s&code=c&error=e#tfa_token=t'])('is built new from %s', (search) => {
    expect(ssoOpenUrl('app-1', place(search))).toBe(`${page}/open?appid=app-1`);
  });

  it('encodes the app id', () => {
    expect(new URL(ssoOpenUrl('a+b&c', place(''))).searchParams.get('appid')).toBe('a+b&c');
  });
});

describe('the texts of SSO', () => {
  const refusal = (id: string, message = 'The words of the server.', status = 403) =>
    new PassflowError({ id, message, status, location: '', time: '' });
  const failed = "We couldn't start the sign-in. Try again.";

  it.each(['error.auth.flow.connection.required', 'error.sso.email.taken', 'error.sso.unavailable'])(
    'an answer with %s shows the message of the server',
    (id) => {
      expect(serverMessageFor(refusal(id))).toBe('The words of the server.');
      expect(ssoStartErrorMessage(refusal(id))).toBe('The words of the server.');
    },
  );

  it.each([
    ['error.sso.start_failed', refusal('error.sso.start_failed', 'Operator detail', 500)],
    ['error.sso.connection_id_required', refusal('error.sso.connection_id_required', 'Operator detail', 400)],
    ['an unknown id', refusal('error.sso.something_new', 'Operator detail', 400)],
    ['a listed id with no message', refusal('error.sso.email.taken', ' ')],
    ['a network failure', new Error('Network Error')],
    ['nothing', undefined],
  ])('a failed start with %s shows our own text', (_name, error) => {
    expect(ssoStartErrorMessage(error)).toBe(failed);
  });

  it('a start while Passflow is unavailable says so', () => {
    expect(ssoStartErrorMessage(refusal(SERVICE_UNAVAILABLE_ERROR_ID, 'x', 503))).toBe(SERVICE_UNAVAILABLE_MESSAGE);
  });

  it('a login page that is not found', () => {
    expect(ssoLoginPageNotFoundMessage).toBe(
      'This sign-in page was not found. Check the link, or ask your administrator for a new one.',
    );
  });
});
