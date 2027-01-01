import { describe, expect, it } from 'vitest';
import { linkAddress } from '../server-screens';

const app = 'https://app.example.com';

describe('linkAddress', () => {
  it.each([
    ['an address with no query takes the whole search', '/signin', 'keep=1&prompt=login', '/signin?keep=1&prompt=login'],
    ['an address with a query drops the search', `${app}/signin?appid=a`, '?keep=1', `${app}/signin?appid=a`],
    ['but keeps prompt=login', `${app}/signin?appid=a`, '?keep=1&prompt=login', `${app}/signin?appid=a&prompt=login`],
    ['in front of a hash route', `${app}/?appid=a#/signin`, '?prompt=login', `${app}/?appid=a&prompt=login#/signin`],
    ['and no other prompt', `${app}/signin?appid=a`, '?prompt=none', `${app}/signin?appid=a`],
    [
      'next to the method',
      `${app}/?appid=a&default_method=#/forgot`,
      '?default_method=phone&prompt=login',
      `${app}/?appid=a&default_method=phone&prompt=login#/forgot`,
    ],
  ])('%s', (_name, to, search, expected) => {
    expect(linkAddress(to, search)).toBe(expected);
  });
});
