import { describe, expect, it } from 'vitest';
import { type RedirectUrlProps, redirectUrlOf } from '../redirect-url';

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
