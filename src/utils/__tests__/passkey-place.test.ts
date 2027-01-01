import { describe, expect, it } from 'vitest';
import { isPasskeyForHostedFormOnly } from '../server-screens';

const app = (sign_in?: string, base_url?: string) => ({ hosted_login: true, sign_in, base_url });

describe('isPasskeyForHostedFormOnly', () => {
  it.each([
    ['not on the hosted page, or an older server', undefined, 'id.example.com', false],
    ['an app that logs in on the hosted page', app(undefined, 'https://app.example.com'), 'id.example.com', false],
    ['the same host', app('/signin', 'https://id.example.com'), 'id.example.com', false],
    ['the same host in capitals', app('/signin', 'https://id.example.com'), 'ID.Example.com', false],
    ['a shared parent domain', app('/signin', 'https://app.example.com'), 'example.com', false],
    ['a form at a hash route of the same host', app('/#/signin', 'https://example.com'), 'example.com', false],
    ['a sibling host', app('/signin', 'https://app.example.com'), 'id.example.com', true],
    ['a form on the parent domain', app('/signin', 'https://example.com'), 'id.example.com', true],
    ['unrelated hosts', app('/signin', 'https://shop.test'), 'id.example.com', true],
    ['a name that only ends the same way', app('/signin', 'https://badexample.com'), 'example.com', true],
    ['a form address without a host', app('/signin'), 'example.com', true],
    ['a form address that cannot be read', app('/signin', 'https://['), 'example.com', true],
  ] as const)('%s', (_name, server, relyingPartyId, expected) => {
    expect(isPasskeyForHostedFormOnly(server, relyingPartyId)).toBe(expected);
  });
});
