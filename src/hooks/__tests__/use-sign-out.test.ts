import { type LogOutOptions, type LogOutResult, Passflow, TokenDeliveryMode, TokenType } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type SignOutInfo, useSignOut } from '@/hooks/use-sign-out';
import { setupErrorMessage, signOutFailedMessage, signOutInfoFailedMessage } from '@/utils/auth-error';

const info: SignOutInfo = { csrf_token: 'csrf-1', app_name: 'Acme Notes', account: 'alex@example.com' };

const reply = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const unparseable = (status: number): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      throw new SyntaxError('Unexpected end of JSON input');
    },
  }) as unknown as Response;

const deferred = () => {
  let resolve: (value: Response) => void = () => undefined;
  const promise = new Promise<Response>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

describe('useSignOut', () => {
  const originalLocation = window.location;
  const originalHistory = window.history;
  const fetchMock = vi.fn();
  const back = vi.fn();

  const stubLocation = (search: string) => {
    Object.defineProperty(window, 'location', { value: { search, href: '' }, writable: true, configurable: true });
  };

  const stubHistory = (length: number) => {
    Object.defineProperty(window, 'history', { value: { length, back }, writable: true, configurable: true });
  };

  const call = (index: number) => {
    const [url, init] = fetchMock.mock.calls[index] as [string, RequestInit | undefined];
    return {
      url: String(url),
      init: init ?? {},
      method: (init?.method ?? 'GET').toUpperCase(),
      headers: new Headers(init?.headers),
    };
  };

  const posts = () => fetchMock.mock.calls.map((_, index) => call(index)).filter((c) => c.method === 'POST');

  const formOf = (init: RequestInit) => new URLSearchParams(String(init.body));

  const mountReady = async (body: SignOutInfo = info) => {
    fetchMock.mockResolvedValueOnce(reply(body));
    const hook = renderHook(() => useSignOut());
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    return hook;
  };

  beforeEach(() => {
    fetchMock.mockReset();
    back.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    stubLocation('?client_id=app-1');
    stubHistory(1);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true, configurable: true });
    Object.defineProperty(window, 'history', { value: originalHistory, writable: true, configurable: true });
  });

  describe('reading the info', () => {
    it('reads the info for the client named in the query, with cookies and asking for JSON', async () => {
      const request = deferred();
      fetchMock.mockReturnValueOnce(request.promise);
      const { result } = renderHook(() => useSignOut());

      expect(result.current.status).toBe('loading');
      await act(async () => request.resolve(reply(info)));
      await waitFor(() => expect(result.current.status).toBe('ready'));

      const get = call(0);
      expect(get.url).toBe('/oidc/end_session/info?client_id=app-1');
      expect(get.method).toBe('GET');
      expect(get.init.credentials).toBe('include');
      expect(get.headers.get('Accept')).toBe('application/json');
    });

    it('reads the info without a query when the screen has no client_id', async () => {
      stubLocation('');
      fetchMock.mockResolvedValueOnce(reply(info));
      const { result } = renderHook(() => useSignOut());

      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(call(0).url).toBe('/oidc/end_session/info');
    });

    it('is ready with the app name and account the server sent', async () => {
      const { result } = await mountReady();

      expect(result.current.info).toEqual(info);
      expect(result.current.error).toBeNull();
    });

    it('is ready with only the token when the server names no app and no account', async () => {
      const { result } = await mountReady({ csrf_token: 'csrf-1' });

      expect(result.current.info?.csrf_token).toBe('csrf-1');
      expect(result.current.info?.app_name).toBeUndefined();
      expect(result.current.info?.account).toBeUndefined();
    });

    it.each<[string, Record<string, unknown>, string | undefined]>([
      ['names an app', { app_id: 'field-app' }, 'field-app'],
      ['says there is no app', { app_id: '' }, ''],
      ['does not carry the key', {}, undefined],
      ['carries a number', { app_id: 42 }, ''],
      ['carries null', { app_id: null }, ''],
      ['carries an object', { app_id: { id: 'field-app' } }, ''],
    ])('takes app_id from an answer that %s', async (_name, fields, expected) => {
      stubLocation('?app_id=login-app&client_id=third-party');
      const { result } = await mountReady({ ...info, ...fields });

      expect(result.current.info?.app_id).toBe(expected);
    });

    it.each<[string, () => void]>([
      ['a 500 answer', () => fetchMock.mockResolvedValueOnce(reply({}, 500))],
      ['a 403 with an empty body', () => fetchMock.mockResolvedValueOnce(unparseable(403))],
      ['a 200 with unreadable JSON', () => fetchMock.mockResolvedValueOnce(unparseable(200))],
      ['a network failure', () => fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
      ['a 200 without csrf_token', () => fetchMock.mockResolvedValueOnce(reply({ app_name: 'Acme Notes' }))],
      ['a 200 with an empty csrf_token', () => fetchMock.mockResolvedValueOnce(reply({ csrf_token: '' }))],
    ])('fails the info on %s, then a retry reads it again and becomes ready', async (_name, failOnce) => {
      failOnce();
      const { result } = renderHook(() => useSignOut());

      await waitFor(() => expect(result.current.status).toBe('info-failed'));
      expect(result.current.error).toBe(signOutInfoFailedMessage);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      fetchMock.mockResolvedValueOnce(reply(info));
      act(() => result.current.retry());

      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(call(1).url).toBe('/oidc/end_session/info?client_id=app-1');
      expect(result.current.info).toEqual(info);
    });
  });

  describe('confirm', () => {
    it('posts the confirm form with the token and every sign-out field from the query', async () => {
      stubLocation('?client_id=app-1&post_logout_redirect_uri=https%3A%2F%2Facme.test%2Fbye&state=s1');
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye?state=s1' }));

      await act(async () => result.current.confirm());

      const [post] = posts();
      expect(posts()).toHaveLength(1);
      expect(post?.url).toBe('/oidc/end_session');
      expect(post?.init.credentials).toBe('include');
      expect(post?.headers.get('Accept')).toBe('application/json');
      const formEncoded =
        post?.init.body instanceof URLSearchParams ||
        post?.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded');
      expect(formEncoded).toBe(true);
      const form = formOf(post?.init ?? {});
      expect(Object.fromEntries(form)).toEqual({
        confirm: '1',
        csrf_token: 'csrf-1',
        client_id: 'app-1',
        post_logout_redirect_uri: 'https://acme.test/bye',
        state: 's1',
      });
    });

    it('leaves out the fields the query does not carry', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));

      await act(async () => result.current.confirm());

      const form = formOf(posts()[0]?.init ?? {});
      expect(Object.fromEntries(form)).toEqual({ confirm: '1', csrf_token: 'csrf-1', client_id: 'app-1' });
      expect(form.has('post_logout_redirect_uri')).toBe(false);
      expect(form.has('state')).toBe(false);
    });

    it('sends client_id and never app_id, to the info and to the confirm', async () => {
      stubLocation('?app_id=login-app&client_id=third-party');
      const { result } = await mountReady({ ...info, app_id: 'field-app' });
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));

      await act(async () => result.current.confirm());

      expect(call(0).url).toBe('/oidc/end_session/info?client_id=third-party');
      expect(posts()[0]?.url).toBe('/oidc/end_session');
      expect(Object.fromEntries(formOf(posts()[0]?.init ?? {}))).toEqual({
        confirm: '1',
        csrf_token: 'csrf-1',
        client_id: 'third-party',
      });
    });

    it('sends no client_id at all when the query has none', async () => {
      stubLocation('');
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));

      await act(async () => result.current.confirm());

      expect(Object.fromEntries(formOf(posts()[0]?.init ?? {}))).toEqual({ confirm: '1', csrf_token: 'csrf-1' });
    });

    it('is signing-out while the confirm is in flight', async () => {
      const { result } = await mountReady();
      const request = deferred();
      fetchMock.mockReturnValueOnce(request.promise);

      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = result.current.confirm();
      });
      expect(result.current.status).toBe('signing-out');

      await act(async () => {
        request.resolve(reply({ redirect_url: 'https://acme.test/bye' }));
        await pending;
      });
      expect(result.current.status).toBe('redirecting');
    });

    it('follows the redirect_url of a 200 and is redirecting', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye?state=s1' }));

      await act(async () => result.current.confirm());

      expect(result.current.status).toBe('redirecting');
      expect(window.location.href).toBe('https://acme.test/bye?state=s1');
    });

    it.each<[string, () => void]>([
      ['a 403 invalid_request', () => fetchMock.mockResolvedValueOnce(reply({ error: 'invalid_request' }, 403))],
      ['a 403 with an empty body', () => fetchMock.mockResolvedValueOnce(unparseable(403))],
      ['a 500', () => fetchMock.mockResolvedValueOnce(unparseable(500))],
      ['a network failure', () => fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
      ['a javascript: redirect', () => fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'javascript:alert(1)' }))],
      ['a 200 without redirect_url', () => fetchMock.mockResolvedValueOnce(reply({}))],
    ])('returns to ready with the generic error after %s, without navigating', async (_name, failOnce) => {
      const { result } = await mountReady();
      failOnce();

      await act(async () => result.current.confirm());

      expect(result.current.status).toBe('ready');
      expect(result.current.error).toBe(signOutFailedMessage);
      expect(window.location.href).toBe('');
      expect(result.current.info).not.toBeNull();
    });

    it.each<[string, () => void]>([
      ['a 403', () => fetchMock.mockResolvedValueOnce(reply({ error: 'invalid_request' }, 403))],
      ['a 500', () => fetchMock.mockResolvedValueOnce(unparseable(500))],
      ['a network failure', () => fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
      ['an unsafe redirect', () => fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'javascript:alert(1)' }))],
    ])('reads a fresh token before retrying a confirm that failed with %s', async (_name, failOnce) => {
      stubLocation('?client_id=app-1&state=s1');
      const { result } = await mountReady();
      failOnce();
      await act(async () => result.current.confirm());
      expect(result.current.error).toBe(signOutFailedMessage);
      const callsBefore = fetchMock.mock.calls.length;

      fetchMock.mockResolvedValueOnce(reply({ ...info, csrf_token: 'csrf-2' }));
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));
      await act(async () => result.current.confirm());

      expect(fetchMock.mock.calls.length - callsBefore).toBe(2);
      const refresh = call(callsBefore);
      const retried = call(callsBefore + 1);
      expect(refresh.method).toBe('GET');
      expect(refresh.url).toBe('/oidc/end_session/info?client_id=app-1');
      expect(retried.method).toBe('POST');
      expect(retried.url).toBe('/oidc/end_session');
      expect(Object.fromEntries(formOf(retried.init))).toEqual({
        confirm: '1',
        csrf_token: 'csrf-2',
        client_id: 'app-1',
        state: 's1',
      });
      expect(result.current.status).toBe('redirecting');
      expect(window.location.href).toBe('https://acme.test/bye');
    });

    it('stays signing-out while the fresh token is being read on a retry', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ error: 'invalid_request' }, 403));
      await act(async () => result.current.confirm());

      const refresh = deferred();
      fetchMock.mockReturnValueOnce(refresh.promise);
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = result.current.confirm();
      });
      expect(result.current.status).toBe('signing-out');
      expect(result.current.error).toBeNull();

      await act(async () => {
        refresh.resolve(reply({ csrf_token: 'csrf-2' }));
        await pending;
      });
      expect(result.current.status).toBe('redirecting');
    });

    it('stays ready with the generic error and posts nothing when the fresh token cannot be read', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ error: 'invalid_request' }, 403));
      await act(async () => result.current.confirm());
      expect(posts()).toHaveLength(1);

      fetchMock.mockResolvedValueOnce(reply({}, 500));
      await act(async () => result.current.confirm());

      expect(posts()).toHaveLength(1);
      expect(result.current.status).toBe('ready');
      expect(result.current.error).toBe(signOutFailedMessage);
      expect(window.location.href).toBe('');
    });

    it('posts the first token without reading the info again when nothing failed', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));

      await act(async () => result.current.confirm());

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(call(1).method).toBe('POST');
      expect(formOf(call(1).init).get('csrf_token')).toBe('csrf-1');
    });
  });

  describe("the page's own client", () => {
    const jwt = (claims: Record<string, unknown>) =>
      [
        btoa(JSON.stringify({ alg: 'none', typ: 'JWT' })).replace(/=+$/, ''),
        btoa(JSON.stringify({ sub: 'user-1', exp: 4102444800, ...claims })).replace(/=+$/, ''),
        'signature',
      ].join('.');
    const tokens = {
      access_token: jwt({ type: 'access' }),
      refresh_token: jwt({ type: 'refresh' }),
      id_token: jwt({ type: 'id_token' }),
    };
    let passflow: Passflow | undefined;

    const signedIn = () => {
      passflow = new Passflow({ url: 'https://auth.test', appId: 'login-app', parseQueryParams: false });
      passflow.setTokens(tokens);
      return passflow;
    };

    const requestTo = (path: string) =>
      fetchMock.mock.calls
        .map(([input, init]) =>
          input instanceof Request ? input : new Request(new URL(String(input), 'http://localhost'), init),
        )
        .find((request) => request.url === `https://auth.test${path}`);

    const storedTokens = () =>
      Object.keys(localStorage)
        .map((key) => localStorage.getItem(key) ?? '')
        .filter((value) => Object.values(tokens).some((token) => value.includes(token)));

    const confirmWith = async (client: Passflow, logout: () => void) => {
      fetchMock.mockResolvedValueOnce(reply(info));
      const { result } = renderHook(() => useSignOut({ passflow: client }));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));
      logout();
      await act(async () => result.current.confirm());
      return result;
    };

    afterEach(() => {
      passflow?.dispose();
      passflow = undefined;
      localStorage.clear();
    });

    it('ends its refresh token, deletes its stored tokens, then redirects', async () => {
      const client = signedIn();
      expect(storedTokens()).not.toHaveLength(0);

      const result = await confirmWith(client, () => fetchMock.mockResolvedValueOnce(reply({ status: 'ok' })));

      const logout = requestTo('/user/logout');
      expect(logout?.method).toBe('POST');
      expect(logout?.headers.get('Authorization')).toBe(`Bearer ${tokens.access_token}`);
      expect(logout?.headers.get('X-Passflow-Clientid')).toBe('login-app');
      expect(await logout?.json()).toEqual({ refresh_token: tokens.refresh_token });
      expect(client.getToken(TokenType.access_token)).toBeUndefined();
      expect(client.getToken(TokenType.refresh_token)).toBeUndefined();
      expect(client.getToken(TokenType.id_token)).toBeUndefined();
      expect(storedTokens()).toEqual([]);
      expect(result.current.status).toBe('redirecting');
      expect(window.location.href).toBe('https://acme.test/bye');
    });

    it.each<[string, () => void]>([
      ['a network failure', () => fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
      ['a 500', () => fetchMock.mockResolvedValueOnce(reply({}, 500))],
    ])('after %s from the revoke, still deletes its stored tokens and redirects', async (_name, logout) => {
      const client = signedIn();

      const result = await confirmWith(client, logout);

      expect(requestTo('/user/logout')).toBeDefined();
      expect(client.getToken(TokenType.access_token)).toBeUndefined();
      expect(client.getToken(TokenType.refresh_token)).toBeUndefined();
      expect(storedTokens()).toEqual([]);
      expect(result.current.status).toBe('redirecting');
      expect(window.location.href).toBe('https://acme.test/bye');
    });

    it("sends the page's post_logout_redirect_uri with the refresh token, for the identity provider's return", async () => {
      stubLocation('?client_id=app-1&post_logout_redirect_uri=https%3A%2F%2Facme.test%2Fbye');
      const client = signedIn();

      await confirmWith(client, () => fetchMock.mockResolvedValueOnce(reply({ status: 'ok' })));

      expect(await requestTo('/user/logout')?.json()).toEqual({
        refresh_token: tokens.refresh_token,
        post_logout_redirect_uri: 'https://acme.test/bye',
      });
    });

    it('with only a refresh token stored, still sends it to be ended', async () => {
      passflow = new Passflow({ url: 'https://auth.test', appId: 'login-app', parseQueryParams: false });
      passflow.setTokens({ refresh_token: tokens.refresh_token } as Parameters<Passflow['setTokens']>[0]);
      const client = passflow;

      const result = await confirmWith(client, () => fetchMock.mockResolvedValueOnce(reply({ status: 'ok' })));

      const logout = requestTo('/user/logout');
      expect(await logout?.json()).toEqual({ refresh_token: tokens.refresh_token });
      expect(client.getToken(TokenType.refresh_token)).toBeUndefined();
      expect(storedTokens()).toEqual([]);
      expect(result.current.status).toBe('redirecting');
      expect(window.location.href).toBe('https://acme.test/bye');
    });

    it('a revoke that does not answer is given up after 3 seconds, then the tokens go and the page redirects', async () => {
      const client = signedIn();
      fetchMock.mockResolvedValueOnce(reply(info));
      const { result } = renderHook(() => useSignOut({ passflow: client }));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));
      let aborted = false;
      fetchMock.mockImplementationOnce(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              aborted = true;
              reject(new DOMException('Aborted', 'AbortError'));
            });
          }),
      );
      vi.useFakeTimers();
      try {
        let done = false;
        const confirming = act(async () => {
          await result.current.confirm();
          done = true;
        });
        await vi.advanceTimersByTimeAsync(2900);
        expect(done).toBe(false);
        expect(client.getToken(TokenType.refresh_token)).toBe(tokens.refresh_token);

        await vi.advanceTimersByTimeAsync(200);
        await confirming;

        expect(aborted).toBe(true);
        expect(done).toBe(true);
      } finally {
        vi.useRealTimers();
      }
      expect(client.getToken(TokenType.refresh_token)).toBeUndefined();
      expect(storedTokens()).toEqual([]);
      expect(window.location.href).toBe('https://acme.test/bye');
    });

    it("goes to the identity provider's sign-out when the revoke answers a saml_logout_url, after the tokens are gone", async () => {
      const client = signedIn();
      const samlLogoutUrl = 'https://idp.test/slo?SAMLRequest=abc&RelayState=r1';
      let hrefWhenTokensWent: string | undefined;
      const reset = client.reset.bind(client);
      vi.spyOn(client, 'reset').mockImplementation((...args: Parameters<Passflow['reset']>) => {
        hrefWhenTokensWent = window.location.href;
        return reset(...args);
      });

      const result = await confirmWith(client, () =>
        fetchMock.mockResolvedValueOnce(reply({ status: 'ok', saml_logout_url: samlLogoutUrl })),
      );

      expect(hrefWhenTokensWent).toBe('');
      expect(client.getToken(TokenType.refresh_token)).toBeUndefined();
      expect(storedTokens()).toEqual([]);
      expect(result.current.status).toBe('redirecting');
      expect(window.location.href).toBe(samlLogoutUrl);
    });

    it.each([
      ['an unsafe', 'javascript:alert(1)'],
      ['an empty', ''],
      ['a non-string', 42],
    ])('follows the redirect_url when the revoke answers %s saml_logout_url', async (_name, samlLogoutUrl) => {
      const client = signedIn();

      const result = await confirmWith(client, () =>
        fetchMock.mockResolvedValueOnce(reply({ status: 'ok', saml_logout_url: samlLogoutUrl })),
      );

      expect(storedTokens()).toEqual([]);
      expect(result.current.status).toBe('redirecting');
      expect(window.location.href).toBe('https://acme.test/bye');
    });

    it('follows the redirect_url when a failed revoke carries a saml_logout_url', async () => {
      const client = signedIn();

      await confirmWith(client, () => fetchMock.mockResolvedValueOnce(reply({ saml_logout_url: 'https://idp.test/slo' }, 500)));

      expect(window.location.href).toBe('https://acme.test/bye');
    });

    it('a failed sign-out leaves its tokens alone', async () => {
      const client = signedIn();
      fetchMock.mockResolvedValueOnce(reply(info));
      const { result } = renderHook(() => useSignOut({ passflow: client }));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      fetchMock.mockResolvedValueOnce(reply({}, 403));

      await act(async () => result.current.confirm());

      expect(requestTo('/user/logout')).toBeUndefined();
      expect(client.getToken(TokenType.refresh_token)).toBe(tokens.refresh_token);
      expect(result.current.status).toBe('ready');
    });
  });

  describe("a cookie app's client", () => {
    const samlLogoutUrl = 'https://idp.test/slo?SAMLRequest=abc';

    // Follows core's contract: a sign-out that succeeds leaves the client in JSON mode, a refused one changes nothing.
    const cookieClient = (...answers: (LogOutResult | Error)[]) => {
      let mode = TokenDeliveryMode.Cookie;
      const client = {
        url: 'https://auth.test',
        getDeliveryMode: () => mode,
        getToken: () => undefined,
        logOut: vi.fn(async (_options?: LogOutOptions) => {
          const answer = answers.shift() ?? {};
          if (answer instanceof Error) throw answer;
          mode = TokenDeliveryMode.JsonBody;
          return answer;
        }),
        reset: vi.fn(),
      };
      return client;
    };

    const mountWith = async (client: ReturnType<typeof cookieClient>) => {
      fetchMock.mockResolvedValueOnce(reply(info));
      const { result } = renderHook(() => useSignOut({ passflow: client as unknown as Passflow }));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      return result;
    };

    it.each<[string, LogOutResult, string]>([
      ['the redirect_url', {}, 'https://acme.test/bye'],
      ["the identity provider's sign-out", { samlLogoutUrl }, samlLogoutUrl],
      ['the redirect_url when the saml address is unsafe', { samlLogoutUrl: 'javascript:alert(1)' }, 'https://acme.test/bye'],
    ])('ends its session first, then the hosted one, and goes to %s', async (_name, answer, target) => {
      const client = cookieClient(answer);
      const result = await mountWith(client);
      client.logOut.mockImplementationOnce(async () => {
        expect(posts()).toHaveLength(0);
        return answer;
      });
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));

      await act(async () => result.current.confirm());

      expect(client.logOut).toHaveBeenCalledTimes(1);
      expect(client.logOut.mock.calls[0]?.[0]?.postLogoutRedirectUri).toBeUndefined();
      expect(posts().map(({ url }) => url)).toEqual(['/oidc/end_session']);
      expect(client.reset).not.toHaveBeenCalled();
      expect(result.current.status).toBe('redirecting');
      expect(window.location.href).toBe(target);
    });

    it("passes on the page's post_logout_redirect_uri", async () => {
      stubLocation('?post_logout_redirect_uri=https%3A%2F%2Facme.test%2Fbye');
      const client = cookieClient();
      const result = await mountWith(client);
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));

      await act(async () => result.current.confirm());

      expect(client.logOut).toHaveBeenCalledWith({ postLogoutRedirectUri: 'https://acme.test/bye' });
    });

    it.each<[string, Error, string]>([
      ['the generic error', new Error('Internal diagnostics'), signOutFailedMessage],
      [
        'the setup text',
        Object.assign(new Error('Internal diagnostics'), { id: 'error.api.origin.not.allowed' }),
        setupErrorMessage,
      ],
    ])('refused, shows %s and leaves both sessions; the next confirm asks again', async (_name, refusal, message) => {
      const client = cookieClient(refusal);
      const result = await mountWith(client);

      await act(async () => result.current.confirm());

      expect(result.current.status).toBe('ready');
      expect(result.current.error).toBe(message);
      expect(posts()).toHaveLength(0);
      expect(client.reset).not.toHaveBeenCalled();
      expect(window.location.href).toBe('');

      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));
      await act(async () => result.current.confirm());

      expect(client.logOut).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe('redirecting');
    });

    it('after a failed end_session, the next confirm sends only that and keeps the first saml address', async () => {
      const client = cookieClient({ samlLogoutUrl });
      const result = await mountWith(client);
      fetchMock.mockResolvedValueOnce(reply({}, 500));
      await act(async () => result.current.confirm());
      expect(result.current.status).toBe('ready');
      expect(result.current.error).toBe(signOutFailedMessage);
      const callsBefore = fetchMock.mock.calls.length;

      fetchMock.mockResolvedValueOnce(reply({ ...info, csrf_token: 'csrf-2' }));
      fetchMock.mockResolvedValueOnce(reply({ redirect_url: 'https://acme.test/bye' }));
      await act(async () => result.current.confirm());

      expect(client.logOut).toHaveBeenCalledTimes(1);
      expect(client.reset).not.toHaveBeenCalled();
      expect(fetchMock.mock.calls.slice(callsBefore).map((_, index) => call(callsBefore + index).url)).toEqual([
        '/oidc/end_session/info?client_id=app-1',
        '/oidc/end_session',
      ]);
      expect(formOf(posts().at(-1)?.init ?? {}).get('csrf_token')).toBe('csrf-2');
      expect(window.location.href).toBe(samlLogoutUrl);
    });
  });

  describe('cancel', () => {
    it('goes back when there is a page to go back to', async () => {
      stubHistory(2);
      const { result } = await mountReady();

      act(() => result.current.cancel());

      expect(back).toHaveBeenCalledTimes(1);
      expect(window.location.href).toBe('');
    });

    it("opens app_id's sign-in page when there is no history, whatever client_id says", async () => {
      stubLocation('?app_id=login-app&client_id=third-party');
      stubHistory(1);
      const { result } = await mountReady();

      act(() => result.current.cancel());

      expect(back).not.toHaveBeenCalled();
      expect(window.location.href).toBe('/web/signin?app_id=login-app');
    });

    it("opens the URL's app_id when the info names another app", async () => {
      stubLocation('?app_id=login-app&client_id=third-party');
      stubHistory(1);
      const { result } = await mountReady({ ...info, app_id: 'field-app' });

      act(() => result.current.cancel());

      expect(window.location.href).toBe('/web/signin?app_id=login-app');
    });

    it('encodes app_id in the sign-in address', async () => {
      stubLocation('?app_id=a%26b%3Dc');
      stubHistory(1);
      const { result } = await mountReady();

      act(() => result.current.cancel());

      expect(window.location.href).toBe('/web/signin?app_id=a%26b%3Dc');
    });

    it.each(['', '?client_id=third-party'])('opens the plain sign-in page without app_id, at "%s"', async (search) => {
      stubLocation(search);
      stubHistory(1);
      const { result } = await mountReady();

      act(() => result.current.cancel());

      expect(back).not.toHaveBeenCalled();
      expect(window.location.href).toBe('/web/signin');
    });

    it('works from the info-failed state too', async () => {
      stubLocation('?app_id=login-app&client_id=third-party');
      stubHistory(1);
      fetchMock.mockResolvedValueOnce(reply({}, 500));
      const { result } = renderHook(() => useSignOut());
      await waitFor(() => expect(result.current.status).toBe('info-failed'));

      act(() => result.current.cancel());

      expect(window.location.href).toBe('/web/signin?app_id=login-app');
    });
  });
});
