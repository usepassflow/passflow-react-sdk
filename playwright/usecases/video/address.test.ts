import { describe, expect, it } from 'vitest';
import { shownAddress } from './address';

const shown = (address: string, surface = 'sdk') => {
  const { host, rest } = shownAddress(address, surface);
  return host + rest;
};

describe('shownAddress', () => {
  it.each(['cookie-login', 'hosted', 'hosted-push'])('shows /%s as the hosted login in every flow', (mount) => {
    expect(shown(`https://app.example.com/${mount}/signup`)).toBe('demo.passflow.cloud/web/signup');
    expect(shown(`https://demo.passflow.cloud/${mount}/signin`, 'hosted')).toBe('demo.passflow.cloud/web/signin');
  });

  it('matches whole parts of a path only', () => {
    expect(shown('https://app.example.com/hosted-page')).toBe('app.example.com/hosted-page');
    expect(shown('https://demo.passflow.cloud/web/hosted/signin', 'hosted')).toBe('demo.passflow.cloud/web/hosted/signin');
  });

  it.each([
    ['/', ''],
    ['/notes', '/notes'],
    ['/signup', '/signup'],
  ])('shows %s of a hosted flow as a page of the app', (path, rest) => {
    expect(shown(`https://demo.passflow.cloud${path}`, 'hosted')).toBe(`app.example.com${rest}`);
  });

  it.each(['/web/signin', '/oidc/device', '/auth/federated/start/google'])('keeps %s of the hosted login', (path) => {
    expect(shown(`https://demo.passflow.cloud${path}`, 'hosted')).toBe(`demo.passflow.cloud${path}`);
    expect(shown(`https://demo.passflow.cloud${path}`)).toBe(`demo.passflow.cloud${path}`);
  });

  it('keeps the address of a client', () => {
    expect(shown('https://ledger-sync.example.com/callback', 'hosted')).toBe('ledger-sync.example.com/callback');
    expect(shown('https://return.example.test/notes', 'hosted')).toBe('return.example.test/notes');
  });

  it('shows the app that asks the hosted login for a sign-in at the address of the app', () => {
    expect(shownAddress('https://rp.example.test/callback?code=secret', 'hosted')).toEqual({
      host: 'app.example.com',
      rest: '/callback',
      tab: 'Acme Portal',
    });
  });

  it.each(['/cookie-app/return/signin', '/google-native-then-redirect/signin', '/in-app/signin', '/push/signin'])(
    'keeps %s of an SDK flow',
    (path) => {
      expect(shown(`https://app.example.com${path}`)).toBe(`app.example.com${path}`);
    },
  );

  it('shows only the harmless parameters and no fragment', () => {
    expect(shown('https://app.example.com/signin?app_id=one&token=secret&error=denied#access_token=secret')).toBe(
      'app.example.com/signin?app_id=one&error=denied',
    );
  });

  it('writes the name of the app on its tab, and the address of any other page', () => {
    expect(shownAddress('https://app.example.com/?code=secret', 'sdk').tab).toBe('Acme Portal');
    expect(shownAddress('https://ledger-sync.example.com/callback?code=secret', 'hosted').tab).toBe(
      'ledger-sync.example.com/callback',
    );
  });

  it("shows the hosted login of a flow for a server of one's own at the address of that server", () => {
    const own = (address: string) => shownAddress(address, 'hosted', true);
    const login = { host: 'auth.example.com', tab: 'Acme Portal' };
    expect(own('https://demo.passflow.cloud/hosted/signin?state=secret')).toEqual({ ...login, rest: '/web/signin' });
    expect(own('https://demo.passflow.cloud/oidc/device?user_code=secret')).toEqual({ ...login, rest: '/oidc/device' });
    expect(own('https://demo.passflow.cloud/notes')).toEqual({ host: 'app.example.com', rest: '/notes', tab: 'Acme Portal' });
    expect(own('https://ledger-sync.example.com/callback').host).toBe('ledger-sync.example.com');
  });

  it('hides a secret on a page whose address it changes', () => {
    expect(shown('https://demo.passflow.cloud/notes?code=secret&id=7#secret', 'hosted')).toBe('app.example.com/notes?id=7');
    expect(shown('https://app.example.com/cookie-login/signin?challenge=secret#secret')).toBe('demo.passflow.cloud/web/signin');
    expect(shown('https://app.example.com/hosted/two-factor-setup-magic-link/secret')).toBe(
      'demo.passflow.cloud/web/two-factor-setup-magic-link/…',
    );
  });
});
