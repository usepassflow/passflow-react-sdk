// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { shownAddress } from './address';

const app = 'app.example.com';
const demo = 'demo.passflow.cloud';
const tab = 'Acme Portal';

describe('portal address and tab', () => {
  it.each([
    { surface: 'sdk', host: app, path: '/cookie-login', rest: '/web' },
    { surface: 'hosted', host: demo, path: '/cookie-login/start', rest: '/web/start' },
    { surface: 'sdk', host: demo, path: '/hosted/sign-in', rest: '/web/sign-in' },
    { surface: 'sdk', host: app, path: '/hosted-push/start', rest: '/web/start' },
    { surface: 'hosted', host: demo, path: '/hosted-push', rest: '/web' },
  ] as const)('maps $path on $host to $rest on the demo host ($surface)', ({ host, path, rest, surface }) => {
    expect(shownAddress(`https://${host}${path}`, surface)).toEqual({ host: demo, rest, tab });
  });

  it('keeps the app host and path when /hosted is not the first segment', () => {
    expect(shownAddress(`https://${app}/portal/hosted`, 'hosted')).toEqual({
      host: app,
      rest: '/portal/hosted',
      tab,
    });
  });

  it.each([
    { path: '/', rest: '' },
    { path: '/notes', rest: '/notes' },
    { path: '/signup', rest: '/signup' },
  ])('shows the demo route $path on the app host in a hosted flow', ({ path, rest }) => {
    expect(shownAddress(`https://${demo}${path}`, 'hosted')).toEqual({ host: app, rest, tab });
  });

  it('keeps a demo app route on the demo host in the SDK', () => {
    expect(shownAddress(`https://${demo}/notes`, 'sdk')).toEqual({ host: demo, rest: '/notes', tab });
  });

  it('leaves a longer segment beginning with a reserved name alone', () => {
    expect(shownAddress(`https://${app}/hosted-pushback`, 'hosted')).toEqual({
      host: app,
      rest: '/hosted-pushback',
      tab,
    });
  });

  it('does not apply portal aliases to another host', () => {
    expect(shownAddress('https://other.example.com/hosted', 'sdk')).toEqual({
      host: 'other.example.com',
      rest: '/hosted',
      tab: 'other.example.com/hosted',
    });
  });

  it('keeps only the five public query pairs in the bar and external tab', () => {
    const query = 'token=private&appid=one&code=hidden&app_id=two&prompt=login&extra=secret&id=42&error=denied';
    const shown = shownAddress(`https://other.example.com/login?${query}#private-fragment`, 'hosted');

    expect(shown.host).toBe('other.example.com');
    expect(shown.rest).toMatch(/^\/login\?[^#]+$/);
    // The allowlist specifies names and values, not their order.
    expect(shown.rest.slice('/login?'.length).split('&').sort()).toEqual([
      'app_id=two',
      'appid=one',
      'error=denied',
      'id=42',
      'prompt=login',
    ]);
    expect(shown.tab).toBe(shown.host + shown.rest);
  });

  it('masks the magic-link suffix in both the address and the external tab', () => {
    const address = 'https://other.example.com/two-factor-setup-magic-link/private-value';

    expect(shownAddress(address, 'sdk')).toEqual({
      host: 'other.example.com',
      rest: '/two-factor-setup-magic-link/…',
      tab: 'other.example.com/two-factor-setup-magic-link/…',
    });
  });
});
