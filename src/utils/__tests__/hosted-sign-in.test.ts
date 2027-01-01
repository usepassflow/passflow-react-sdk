import { type AuthRedirectOptions, Passflow, PassflowError, PassflowOidcError } from '@passflow/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupErrorMessage, setupErrorMessageFrom } from '../auth-error';
import { forgetReturnPath, goToHostedSignIn, rememberReturnPath, startHostedSignIn, takeReturnPath } from '../hosted-sign-in';

const returnKey = 'passflow_return_to';

const fakePassflow = () => {
  const authRedirect = vi.fn(async () => undefined);
  return { passflow: { authRedirect } as unknown as Passflow, authRedirect };
};

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, '', '/account/settings?tab=2#x');
});

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('the remembered page', () => {
  it('keeps the query and the fragment, and is read once', () => {
    rememberReturnPath();

    expect(takeReturnPath()).toBe('/account/settings?tab=2#x');
    expect(takeReturnPath()).toBeUndefined();
  });

  it.each([
    ['/recovery?keep=1&recovery_token=t&user_id=u1', '/recovery?keep=1'],
    ['/recovery#recovery_token=t&user_id=u1', '/recovery'],
    ['/#/recovery?recovery_token=t&user_id=u1', '/#/recovery'],
  ])("has no administrator's link: %s", (page, kept) => {
    window.history.replaceState(null, '', page);
    rememberReturnPath();
    expect(sessionStorage.getItem(returnKey)).toBe(kept);

    rememberReturnPath(page);
    expect(sessionStorage.getItem(returnKey)).toBe(kept);
  });

  it('can be forgotten', () => {
    rememberReturnPath();
    forgetReturnPath();

    expect(takeReturnPath()).toBeUndefined();
  });

  it('goToHostedSignIn leaves it as it is', async () => {
    const { passflow, authRedirect } = fakePassflow();
    sessionStorage.setItem(returnKey, '/notes');

    await goToHostedSignIn(passflow, { redirectUrl: 'https://app.example.com/' });

    expect(authRedirect).toHaveBeenCalledWith({ redirectUrl: 'https://app.example.com/' });
    expect(sessionStorage.getItem(returnKey)).toBe('/notes');
  });
});

describe('startHostedSignIn', () => {
  it('with no redirect URL, asks to come back to the app root and remembers the page', async () => {
    const { passflow, authRedirect } = fakePassflow();

    await startHostedSignIn(passflow);

    expect(authRedirect).toHaveBeenCalledWith({ redirectUrl: `${window.location.origin}/` });
    expect(sessionStorage.getItem(returnKey)).toBe('/account/settings?tab=2#x');
  });

  it('keeps the other options it is given', async () => {
    const { passflow, authRedirect } = fakePassflow();

    await startHostedSignIn(passflow, { url: 'https://auth.example.com', scopes: ['openid'] });

    expect(authRedirect).toHaveBeenCalledWith({
      url: 'https://auth.example.com',
      scopes: ['openid'],
      redirectUrl: `${window.location.origin}/`,
    });
  });

  it('passes an explicit redirect URL through unchanged and remembers nothing', async () => {
    const { passflow, authRedirect } = fakePassflow();
    const options = { redirectUrl: 'https://app.example.com/callback', scopes: ['email'] };

    await startHostedSignIn(passflow, options);

    expect(authRedirect).toHaveBeenCalledWith(options);
    expect(sessionStorage.getItem(returnKey)).toBeNull();
  });

  it('with an explicit redirect URL, forgets a page an abandoned sign-in stored', async () => {
    const { passflow, authRedirect } = fakePassflow();
    sessionStorage.setItem(returnKey, '/stale/page');

    await startHostedSignIn(passflow, { redirectUrl: 'https://app.example.com/callback' });

    expect(authRedirect).toHaveBeenCalledWith({ redirectUrl: 'https://app.example.com/callback' });
    expect(sessionStorage.getItem(returnKey)).toBeNull();
  });

  it('sends a path as the full address', async () => {
    const { passflow, authRedirect } = fakePassflow();

    await startHostedSignIn(passflow, { redirectUrl: '/app/', scopes: ['email'] });

    expect(authRedirect).toHaveBeenCalledWith({ redirectUrl: `${window.location.origin}/app/`, scopes: ['email'] });
  });

  it('still signs in when sessionStorage refuses the write', async () => {
    const { passflow, authRedirect } = fakePassflow();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });

    await startHostedSignIn(passflow);

    expect(authRedirect).toHaveBeenCalledWith({ redirectUrl: `${window.location.origin}/` });
  });

  it('passes on a rejection of the redirect', async () => {
    const { passflow, authRedirect } = fakePassflow();
    authRedirect.mockRejectedValueOnce(new Error('settings unavailable'));

    await expect(startHostedSignIn(passflow)).rejects.toThrow('settings unavailable');
  });

  describe('when core refuses the start', () => {
    const refuseWith = async (error: unknown, options?: AuthRedirectOptions) => {
      const { passflow, authRedirect } = fakePassflow();
      authRedirect.mockRejectedValueOnce(error);
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await expect(startHostedSignIn(passflow, options)).rejects.toBe(error);
      return log.mock.calls;
    };

    it.each<[string, AuthRedirectOptions | undefined]>([
      ['with no redirect URL', undefined],
      ['with its own redirect URL', { redirectUrl: 'https://app.example.com/callback' }],
    ])('writes the code and message of a setup error to the console once, %s', async (_case, options) => {
      const error = new PassflowOidcError('CONFIDENTIAL_CLIENT', 'This app is confidential');

      expect(await refuseWith(error, options)).toEqual([['[passflow] CONFIDENTIAL_CLIENT: This app is confidential']]);
    });

    it('writes the id of a setup error the server sent', async () => {
      const id = 'error.api.origin.not.allowed';
      const error = new PassflowError({ id, message: 'Origin refused', status: 403, location: '/app/settings', time: '' });

      expect(await refuseWith(error)).toEqual([[`[passflow] ${id}: Origin refused`]]);
    });

    it('writes an address in the message without its query and fragment', async () => {
      const error = new PassflowOidcError(
        'SECURE_CONTEXT_REQUIRED',
        'Open https://app.example.com/a?token=one#two or http://other.example.com#three instead',
      );

      expect(await refuseWith(error)).toEqual([
        ['[passflow] SECURE_CONTEXT_REQUIRED: Open https://app.example.com/a or http://other.example.com instead'],
      ]);
    });

    it('gets a setup error from the real client when it has no app id', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const passflow = new Passflow({ url: 'https://auth.example.com', parseQueryParams: false });

      const error = await startHostedSignIn(passflow).catch((reason: unknown) => reason);

      expect(error).toMatchObject({ name: 'PassflowOidcError', code: 'APP_ID_MISSING' });
      expect(setupErrorMessageFrom(error)).toBe(setupErrorMessage);
      expect(log.mock.calls).toEqual([[expect.stringMatching(/^\[passflow\] APP_ID_MISSING: /)]]);
    });

    it('writes nothing for any other failure', async () => {
      expect(await refuseWith(new Error('settings unavailable'))).toEqual([]);
    });
  });
});

describe('takeReturnPath', () => {
  it('gives nothing when no page was remembered', () => {
    expect(takeReturnPath()).toBeUndefined();
  });

  it('gives the remembered page once, then nothing', () => {
    sessionStorage.setItem(returnKey, '/account/settings?tab=2#x');

    expect(takeReturnPath()).toBe('/account/settings?tab=2#x');
    expect(sessionStorage.getItem(returnKey)).toBeNull();
    expect(takeReturnPath()).toBeUndefined();
  });

  it('gives the page with its dot segments resolved', () => {
    sessionStorage.setItem(returnKey, '/account/../settings/./billing?tab=2');

    expect(takeReturnPath()).toBe('/settings/billing?tab=2');
  });

  it('keeps a page whose path is percent-encoded', () => {
    sessionStorage.setItem(returnKey, '/files/a%20b%2Fc?q=1');

    expect(takeReturnPath()).toBe('/files/a%20b%2Fc?q=1');
  });

  it.each([
    'https://evil.example/x',
    '//evil.example/x',
    '/\\evil.example/x',
    '/..//evil.example/x',
    '/.//evil.example/x',
    '/a/..//evil.example/x',
    '/a/../\\evil.example/x',
    '/account\\settings',
    '/%2e%2e//evil.example/x',
    '/\t/evil.example',
    '/\n/evil.example',
    '/%09/evil.example',
    '/%2F%2Fevil.example/x',
    '/%5Cevil.example/x',
    '/%E0%A4%A',
    'javascript:alert(1)',
    'account',
    '',
  ])('gives the app root for %j, which is not a path on this origin', (stored) => {
    sessionStorage.setItem(returnKey, stored);

    expect(takeReturnPath()).toBe('/');
    expect(sessionStorage.getItem(returnKey)).toBeNull();
  });

  it('gives nothing when sessionStorage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });

    expect(takeReturnPath()).toBeUndefined();
  });
});
