import { describe, expect, it } from 'vitest';
import { fullRedirectUrl, type RedirectUrlProps, redirectUrlOf } from '../redirect-url';

describe('redirectUrlOf', () => {
  it.each<[RedirectUrlProps, string | undefined]>([
    [{}, undefined],
    [{ redirectUrl: '/new' }, '/new'],
    [{ successAuthRedirect: '/old' }, '/old'],
    [{ redirectUrl: '/new', successAuthRedirect: '/old' }, '/new'],
    [{ redirectUrl: undefined, successAuthRedirect: '/old' }, '/old'],
  ])('%j gives %s', (props, address) => {
    expect(redirectUrlOf(props)).toBe(address);
  });
});

describe('fullRedirectUrl', () => {
  it.each([
    ['/', `${window.location.origin}/`],
    ['/notes?id=7', `${window.location.origin}/notes?id=7`],
    ['notes', `${window.location.origin}/notes`],
    ['https://app.example.com', 'https://app.example.com'],
    ['com.example.app://callback', 'com.example.app://callback'],
    ['//other.example.com/notes', '//other.example.com/notes'],
    ['http://[', 'http://['],
    ['', ''],
  ])('%j is sent as %j', (redirectUrl, sent) => {
    expect(fullRedirectUrl(redirectUrl)).toBe(sent);
  });
});
