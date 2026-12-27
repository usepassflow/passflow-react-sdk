import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ConsentInfo, useConsent } from '../use-consent';

const info: ConsentInfo = {
  client_id: 'acme-notes-client',
  app_name: 'Acme Notes',
  app_logo_url: '',
  requested_scopes: ['openid', 'profile', 'email'],
  scope_metadata: [{ scope: 'profile', label: 'View your profile', description: 'Your name and picture.' }],
  redirect_uri: 'https://acme.test/callback',
  state: 'state-1',
  response_mode: 'query',
  first_party: false,
  csrf_token: 'csrf-1',
};

const reply = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const deferred = () => {
  let resolve: (value: Response) => void = () => undefined;
  const promise = new Promise<Response>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const unparseable = (status: number): Response =>
  ({
    ok: false,
    status,
    json: async () => {
      throw new SyntaxError('Unexpected token <');
    },
  }) as unknown as Response;

describe('useConsent', () => {
  const originalLocation = window.location;
  const fetchMock = vi.fn();

  const stubLocation = (search: string) => {
    Object.defineProperty(window, 'location', { value: { search, href: '' }, writable: true });
  };

  const mountReady = async (body: ConsentInfo = info) => {
    fetchMock.mockResolvedValueOnce(reply(body));
    const hook = renderHook(() => useConsent());
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    return hook;
  };

  const lastPost = () => {
    const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
    return { url, init, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> };
  };

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    stubLocation('?consent_challenge_id=abc');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
  });

  describe('loading the staged request', () => {
    it('is invalid without a consent_challenge_id and never calls the server', async () => {
      stubLocation('');
      const { result } = renderHook(() => useConsent());

      await waitFor(() => expect(result.current.status).toBe('invalid'));
      expect(result.current.error).toEqual({
        message: 'Invalid consent link',
        description: 'This consent link is missing required information. Please return to the service and try again.',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('reads the request by id, same-origin and without credentials in a header', async () => {
      stubLocation('?consent_challenge_id=a/b c');
      fetchMock.mockResolvedValueOnce(reply(info));
      const { result } = renderHook(() => useConsent());

      await waitFor(() => expect(result.current.status).toBe('ready'));
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/oidc/requests/a%2Fb%20c');
      expect(init.credentials).toBe('same-origin');
      expect(init.method).toBe('GET');
      expect(init.headers).not.toHaveProperty('Authorization');
    });

    it('starts with every requested scope granted', async () => {
      const { result } = await mountReady();

      expect(result.current.info).toEqual(info);
      expect(result.current.grantedScopes).toEqual(['openid', 'profile', 'email']);
    });

    it('hands over what the server says about the client', async () => {
      const extended: ConsentInfo = {
        ...info,
        issuer: 'https://auth.example.com',
        client_kind: 'metadata_document',
        client_host: 'claude.ai',
        redirect_host: 'localhost',
        verified: true,
        resources: [{ uri: 'https://mcp.example.com/mcp', name: 'Example MCP' }],
        warnings: [{ code: 'localhost_redirect', severity: 'notice', message: 'Runs on this computer.' }],
      };
      const { result } = await mountReady(extended);

      expect(result.current.info).toEqual(extended);
    });

    it.each<[string, Partial<ConsentInfo>]>([
      ['without the client fields', {}],
      ['with null lists', { resources: null, warnings: null }],
    ])('accepts a response %s and can still be allowed', async (_name, fields) => {
      const body = { ...info, ...fields };
      const { result } = await mountReady(body);
      expect(result.current.info).toEqual(body);
      expect(result.current.error).toBeNull();
      fetchMock.mockResolvedValueOnce(reply({ kind: 'redirect', url: 'https://acme.test/callback?code=1' }));

      await act(async () => result.current.allow());

      expect(lastPost().body).toEqual({ granted_scopes: ['openid', 'profile', 'email'] });
      expect(result.current.status).toBe('redirecting');
    });

    it('turns a rejected id into a terminal invalid state with the server description', async () => {
      fetchMock.mockResolvedValueOnce(reply({ error: 'not_found', error_description: 'This request has expired.' }, 404));
      const { result } = renderHook(() => useConsent());

      await waitFor(() => expect(result.current.status).toBe('invalid'));
      expect(result.current.error).toEqual({
        message: 'Consent request unavailable',
        description: 'This request has expired.',
      });
    });

    it('distinguishes a server fault and survives a non-JSON error body', async () => {
      fetchMock.mockResolvedValueOnce(unparseable(502));
      const { result } = renderHook(() => useConsent());

      await waitFor(() => expect(result.current.status).toBe('invalid'));
      expect(result.current.error?.message).toBe('Something went wrong');
      expect(result.current.error?.description).toBe(
        'We could not load this consent request. Please return to the service and try again.',
      );
    });

    it('reports a network failure as a connection error', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const { result } = renderHook(() => useConsent());

      await waitFor(() => expect(result.current.status).toBe('invalid'));
      expect(result.current.error).toEqual({ message: 'Connection error', description: 'Failed to fetch' });
    });

    it('ignores a response that arrives after unmount', async () => {
      const request = deferred();
      fetchMock.mockReturnValueOnce(request.promise);
      const { result, unmount } = renderHook(() => useConsent());

      unmount();
      await act(async () => request.resolve(reply(info)));

      expect(result.current.status).toBe('loading');
      expect(result.current.info).toBeNull();
    });
  });

  describe('scopes', () => {
    it('toggles a scope off and on while keeping the requested order', async () => {
      const { result } = await mountReady();

      act(() => result.current.toggleScope('profile'));
      expect(result.current.grantedScopes).toEqual(['openid', 'email']);

      act(() => result.current.toggleScope('profile'));
      expect(result.current.grantedScopes).toEqual(['openid', 'profile', 'email']);
    });

    it('starts a resource scope off only when the server says so, and submits the required and switched-on ones', async () => {
      const { result } = await mountReady({
        ...info,
        requested_scopes: ['mcp', 'notes:read', 'notes:write', 'notes:share', 'openid', 'email'],
        resources: [
          {
            uri: 'https://notes.example/mcp',
            scopes: [
              { scope: 'notes:read', label: 'Read your notes', required: true, default_on: false },
              { scope: 'notes:write', label: 'Write your notes', required: false, default_on: true },
              { scope: 'notes:share', label: 'Share your notes', required: false, default_on: false },
            ],
          },
          { uri: 'https://broken.example', scopes: 'nope' as never },
        ],
      });

      expect(result.current.grantedScopes).toEqual(['mcp', 'notes:read', 'notes:write', 'openid', 'email']);

      act(() => result.current.toggleScope('notes:share'));
      act(() => result.current.toggleScope('notes:write'));
      act(() => result.current.toggleScope('email'));
      fetchMock.mockResolvedValueOnce(reply({ kind: 'redirect', url: 'https://acme.test/callback?code=1' }));
      await act(async () => result.current.allow());

      expect(lastPost().body).toEqual({ granted_scopes: ['mcp', 'notes:read', 'notes:share', 'openid'] });
    });

    it('starts a resource scope with no default_on switched on', async () => {
      const { result } = await mountReady({
        ...info,
        requested_scopes: ['openid', 'notes:write'],
        resources: [{ uri: 'https://notes.example/mcp', scopes: [{ scope: 'notes:write', label: 'Write your notes' }] }],
      });

      expect(result.current.grantedScopes).toEqual(['openid', 'notes:write']);
    });

    it('keeps a scope granted when one card marks it required and another starts it off', async () => {
      const { result } = await mountReady({
        ...info,
        requested_scopes: ['openid', 'notes:read'],
        resources: [
          {
            uri: 'https://a.example/mcp',
            scopes: [{ scope: 'notes:read', label: 'Read', required: false, default_on: false }],
          },
          { uri: 'https://b.example/mcp', scopes: [{ scope: 'notes:read', label: 'Read', required: true }] },
        ],
      });
      fetchMock.mockResolvedValueOnce(reply({ kind: 'redirect', url: 'https://acme.test/callback?code=1' }));
      await act(async () => result.current.allow());

      expect(lastPost().body).toEqual({ granted_scopes: ['openid', 'notes:read'] });
    });

    it('falls back to the bare scope when the server sent no metadata for it', async () => {
      const { result } = await mountReady();

      expect(result.current.scopeMetadata('profile').label).toBe('View your profile');
      expect(result.current.scopeMetadata('email')).toEqual({ scope: 'email', label: 'email', description: '' });
    });

    it('clears a stale error when the selection changes', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ error_description: 'Nope.' }, 400));
      await act(async () => result.current.allow());
      expect(result.current.error?.message).toBe('Nope.');

      act(() => result.current.toggleScope('email'));
      expect(result.current.error).toBeNull();
    });
  });

  describe('allow', () => {
    it.each<[string, Partial<ConsentInfo>]>([
      ['missing claims', {}],
      ['empty claims', { claims: [] }],
      [
        'scoped and unconditional claims',
        {
          claims: [
            { entry: 'claim:email', name: 'email', kind: 'scope', scope: 'email' },
            { entry: 'claim:email', name: 'email', kind: 'access_list' },
            { entry: 'claim:plan', name: 'plan', kind: 'custom', description: 'Your plan' },
          ],
        },
      ],
    ])('submits only ordered granted scopes with %s', async (_name, fields) => {
      const { result } = await mountReady({
        ...info,
        requested_scopes: ['profile', 'email', 'openid'],
        scope_metadata: [
          { scope: 'openid', label: 'Sign in', description: '', required: true },
          ...info.scope_metadata,
          { scope: 'email', label: 'Email', description: '' },
        ],
        ...fields,
      });
      expect(result.current.claims).toEqual(fields.claims ?? []);
      act(() => result.current.toggleScope('profile'));
      act(() => result.current.toggleScope('email'));
      act(() => result.current.toggleScope('profile'));
      fetchMock.mockResolvedValueOnce(reply({ kind: 'redirect', url: info.redirect_uri }));

      await act(() => result.current.allow());

      expect(lastPost().body).toEqual({ granted_scopes: ['profile', 'openid'] });
    });

    it('identifies an empty selection only until a scope is restored', async () => {
      const { result } = await mountReady({ ...info, requested_scopes: ['profile'] });
      expect(result.current.noScopeOn).toBe(false);
      act(() => result.current.toggleScope('profile'));
      expect(result.current.noScopeOn).toBe(true);
      act(() => result.current.toggleScope('profile'));
      expect(result.current.noScopeOn).toBe(false);
    });

    it('submits only the scopes still switched on, carrying the CSRF token', async () => {
      const { result } = await mountReady();
      act(() => result.current.toggleScope('profile'));
      fetchMock.mockResolvedValueOnce(reply({ kind: 'redirect', url: 'https://acme.test/callback?code=1' }));

      await act(async () => result.current.allow());

      const post = lastPost();
      expect(post.url).toBe('/oidc/requests/abc/consent');
      expect(post.init.method).toBe('POST');
      expect(post.init.credentials).toBe('same-origin');
      expect(post.headers['X-Passflow-CSRF']).toBe('csrf-1');
      expect(post.body).toEqual({ granted_scopes: ['openid', 'email'] });
    });

    it('follows a redirect decision', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ kind: 'redirect', url: 'https://acme.test/callback?code=1' }));

      await act(async () => result.current.allow());

      expect(result.current.status).toBe('redirecting');
      expect(window.location.href).toBe('https://acme.test/callback?code=1');
    });

    it('executes a form_post decision as a hidden POST form', async () => {
      const { result } = await mountReady();
      let submitted: HTMLFormElement | undefined;
      vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
        submitted = this;
      });
      fetchMock.mockResolvedValueOnce(
        reply({ kind: 'form_post', action: 'https://acme.test/callback', fields: { code: 'c-1', state: 'state-1' } }),
      );

      await act(async () => result.current.allow());

      expect(result.current.status).toBe('redirecting');
      expect(submitted?.method).toBe('post');
      expect(submitted?.action).toBe('https://acme.test/callback');
      expect(submitted?.style.display).toBe('none');
      const fields = Array.from(submitted?.querySelectorAll('input') ?? []).map((input) => [input.name, input.value]);
      expect(fields).toEqual([
        ['code', 'c-1'],
        ['state', 'state-1'],
      ]);
      for (const input of submitted?.querySelectorAll('input') ?? []) expect(input.type).toBe('hidden');
    });

    it('does not follow a redirect decision to a script address', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ kind: 'redirect', url: 'java\tscript:void(0)' }));

      await act(async () => result.current.allow());

      expect(window.location.href).toBe('');
      expect(result.current.status).toBe('ready');
      expect(result.current.error).toEqual({ message: 'Unexpected response from server.' });
    });

    it('does not post a form_post decision to a script address', async () => {
      const { result } = await mountReady();
      const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
      fetchMock.mockResolvedValueOnce(reply({ kind: 'form_post', action: 'javascript:void(0)', fields: { code: 'c-1' } }));

      await act(async () => result.current.allow());

      expect(submit).not.toHaveBeenCalled();
      expect(result.current.status).toBe('ready');
      expect(result.current.error).toEqual({ message: 'Unexpected response from server.' });
    });

    it.each([
      ['a redirect decision with an empty address', { kind: 'redirect', url: '' }],
      ['a form_post decision with an empty action', { kind: 'form_post', action: '', fields: { code: 'c-1' } }],
    ])('does not follow %s', async (_name, decision) => {
      const { result } = await mountReady();
      const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
      fetchMock.mockResolvedValueOnce(reply(decision));

      await act(async () => result.current.allow());

      expect(submit).not.toHaveBeenCalled();
      expect(window.location.href).toBe('');
      expect(result.current.error).toEqual({ message: 'Unexpected response from server.' });
    });

    it("follows a redirect decision to an app's own scheme", async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ kind: 'redirect', url: 'com.example.app:/oauth?code=1' }));

      await act(async () => result.current.allow());

      expect(window.location.href).toBe('com.example.app:/oauth?code=1');
    });

    it('is working while the decision is in flight and clears the previous error', async () => {
      const { result } = await mountReady();
      const request = deferred();
      fetchMock.mockReturnValueOnce(request.promise);

      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = result.current.allow();
      });
      expect(result.current.status).toBe('working');
      expect(result.current.error).toBeNull();

      await act(async () => {
        request.resolve(reply({ kind: 'redirect', url: 'https://acme.test/callback' }));
        await pending;
      });
      expect(result.current.status).toBe('redirecting');
    });

    it('returns to ready with the server message so the user can retry', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ error_description: 'The CSRF token is invalid.' }, 403));

      await act(async () => result.current.allow());

      expect(result.current.status).toBe('ready');
      expect(result.current.error).toEqual({ message: 'The CSRF token is invalid.' });
      expect(window.location.href).toBe('');
    });

    it('falls back to generic copy when the failure has no description', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(unparseable(500));

      await act(async () => result.current.allow());

      expect(result.current.status).toBe('ready');
      expect(result.current.error?.message).toBe('Could not submit your decision. Please try again.');
    });

    it('returns to ready when the network fails mid-decision', async () => {
      const { result } = await mountReady();
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      await act(async () => result.current.allow());

      expect(result.current.status).toBe('ready');
      expect(result.current.error?.message).toBe('Failed to fetch');
    });

    it('does not follow an unrecognised decision kind', async () => {
      const { result } = await mountReady();
      fetchMock.mockResolvedValueOnce(reply({ kind: 'teleport' }));

      await act(async () => result.current.allow());

      expect(result.current.status).toBe('ready');
      expect(result.current.error?.message).toBe('Unexpected response from server.');
      expect(window.location.href).toBe('');
    });
  });

  describe('deny', () => {
    it('refuses with access_denied and the CSRF token, ignoring the selected scopes', async () => {
      const { result } = await mountReady();
      act(() => result.current.toggleScope('profile'));
      fetchMock.mockResolvedValueOnce(reply({ kind: 'redirect', url: 'https://acme.test/callback?error=access_denied' }));

      await act(async () => result.current.deny());

      const post = lastPost();
      expect(post.url).toBe('/oidc/requests/abc/reject');
      expect(post.headers['X-Passflow-CSRF']).toBe('csrf-1');
      expect(post.body).toEqual({ error: 'access_denied', error_description: 'User denied consent' });
      expect(result.current.status).toBe('redirecting');
      expect(window.location.href).toBe('https://acme.test/callback?error=access_denied');
    });
  });

  it('does nothing when a decision is attempted before the request has loaded', async () => {
    fetchMock.mockReturnValueOnce(new Promise<Response>(() => undefined));
    const { result } = renderHook(() => useConsent());

    await act(async () => result.current.allow());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('loading');
  });
});
