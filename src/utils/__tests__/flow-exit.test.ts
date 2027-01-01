import { afterEach, describe, expect, it } from 'vitest';
import { cleanPageAddress, flowAddress, signInAddress } from '../flow-exit';

const token = (claims: object) => `${btoa('{}')}.${btoa(JSON.stringify(claims))}.signature`;
const at = (address: string) => window.history.replaceState(null, '', address);
const searchFor = (search: string, judgesSession = false) =>
  Object.fromEntries(new URLSearchParams(signInAddress({ pathname: '/auth/signin', search }, undefined, judgesSession).search));

afterEach(() => at('/'));

describe('where the flow is when it is left', () => {
  it('is the location the app passes, whatever the router type', () => {
    at('/page?of=page#/hash/signin?of=fragment');
    const location = { pathname: '/app/signup', search: '?of=app' };
    expect(flowAddress('hash', location)).toEqual(location);
  });

  it('is in the fragment on the hash router', () => {
    at('/page?of=page#/auth/signup?of=fragment');
    expect(flowAddress('hash')).toEqual({ pathname: '/auth/signup', search: '?of=fragment' });
  });

  it('is the address without its fragment on the browser router', () => {
    at('/auth/signup?of=page#/hash/signin?of=fragment');
    expect(flowAddress('browser')).toEqual({ pathname: '/auth/signup', search: '?of=page' });
  });

  it('is nowhere on the memory router', () => {
    expect(flowAddress('memory')).toBeUndefined();
  });
});

describe('the sign-in address of the flow', () => {
  it.each([
    ['/auth/signup', undefined, '/auth/signin'],
    ['/auth/invitation', undefined, '/auth/signin'],
    ['/', undefined, '/signin'],
    ['/elsewhere', 'auth/', '/auth/signin'],
    ['/auth/signup', '', '/signin'],
    ['//evil.example/signin', undefined, '/evil.example/signin'],
  ])('%s with the prefix %s: %s', (pathname, pathPrefix, expected) => {
    expect(signInAddress({ pathname, search: '' }, pathPrefix, false)).toEqual({ pathname: expected, search: '' });
  });

  it('has one question mark whether or not the search has one', () => {
    for (const search of ['?appid=app', 'appid=app']) {
      expect(signInAddress({ pathname: '/signin', search }, undefined, false).search).toBe('?appid=app');
      expect(signInAddress({ pathname: '/signin', search }, undefined, true).search).toBe('?appid=app&prompt=login');
    }
  });

  it('drops the error and what belonged to the attempt', () => {
    expect(searchFor('?error=e&message=m&code=c&otp=1&token=t&state=s&email=a')).toEqual({ state: 's', email: 'a' });
    expect(searchFor('?error=e&message=m&code=c&otp=1&token=t&state=s&email=a', true)).toEqual({ state: 's', prompt: 'login' });
  });

  it.each([
    ['an open request', '?parent_challenge_id=parent-1', { state: 's', prompt: 'login' }],
    ['no request', '', { state: 's' }],
  ])('with %s', (_name, page, expected) => {
    at(`/recovery${page}`);
    expect(searchFor('?error=e&state=s')).toEqual(expected);
  });

  it('keeps an invitation only when it can be read', () => {
    const invitation = token({ type: 'invite' });
    expect(searchFor(`?invite_token=${invitation}`)).toEqual({ invite_token: invitation });
    expect(searchFor('?invite_token=broken&state=s')).toEqual({ state: 's' });
  });

  it('keeps a redirectto only when it carries no error itself', () => {
    const search = (target: string) => `?${new URLSearchParams({ redirectto: target })}`;
    expect(searchFor(search('https://app.example/?view=1'))).toEqual({ redirectto: 'https://app.example/?view=1' });
    expect(searchFor(search('https://app.example/?error=failed'))).toEqual({});
  });
});

describe("cleaning the page's address", () => {
  it('drops the redirect error and keeps the rest, the fragment too', () => {
    at(`/page?router=hash&error=e&message=m&token=kept&redirectto=${encodeURIComponent('/x?error=e')}#/signup?a=1`);
    cleanPageAddress();
    expect(window.location.href).toBe(`${window.location.origin}/page?router=hash&token=kept#/signup?a=1`);
  });

  it('takes a new fragment', () => {
    at('/page?error=e#/signup');
    cleanPageAddress('#/signin?a=1');
    expect(window.location.href).toBe(`${window.location.origin}/page#/signin?a=1`);
  });
});
