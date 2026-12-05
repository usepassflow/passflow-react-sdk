import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adoptServerLastSignInMethod as adopt,
  lastSignInMethodOf,
  readLastSignInMethod as read,
  recordLastSignInMethod as record,
} from '../last-sign-in-method';

const key = 'passflow_last_sign_in_method_app';
const cookie = 'passflow_last_method_app';
const setCookie = (value: string) => {
  document.cookie = `${cookie}=${value}; Path=/`;
};
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  document.cookie = `${cookie}=; Path=/; Max-Age=0`;
});
describe('REQ-6 last completed sign-in method', () => {
  it('missing id, missing key, and unknown values are not sign-in history', () => {
    record(undefined, 'google');
    expect(localStorage.length).toBe(0);
    expect(read(undefined)).toBeNull();
    expect(read('app')).toBeNull();
    localStorage.setItem(key, 'facebook');
    expect(read('app')).toBeNull();
  });
  it.each([
    ['google', 'google'],
    ['facebook', 'other'],
    [undefined, 'other'],
  ] as const)('maps %s to %s and records only for this app', (provider, method) => {
    expect(lastSignInMethodOf(provider)).toBe(method);
    record('app', method);
    expect(localStorage.getItem(key)).toBe(method);
    expect(read('app')).toBe(method);
    expect(read('unrelated')).toBeNull();
  });
  it.each(['google', 'other'] as const)('adopts %s once and expires the cookie', (method) => {
    setCookie(method);
    expect(document.cookie).toContain(`${cookie}=`);
    adopt('app');
    expect(read('app')).toBe(method);
    expect(document.cookie).not.toContain(`${cookie}=`);
    localStorage.clear();
    adopt('app');
    expect(localStorage.length).toBe(0);
  });
  it('ignores an invalid cookie and removes it', () => {
    record('app', 'other');
    setCookie('not-a-method');
    adopt('app');
    expect(read('app')).toBe('other');
    expect(document.cookie).not.toContain(`${cookie}=`);
  });
  it('a fresh local completion supersedes the older server cookie', () => {
    setCookie('google');
    record('app', 'other');
    expect(document.cookie).not.toContain(`${cookie}=`);
    adopt('app');
    expect(read('app')).toBe('other');
  });
  it('blocked storage does not interrupt sign-in', () => {
    const denied = () => {
      throw new DOMException('Unavailable', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(denied);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied);
    expect(read('app')).toBeNull();
    expect(() => record('app', 'google')).not.toThrow();
    setCookie('google');
    expect(() => adopt('app')).not.toThrow();
  });
});
