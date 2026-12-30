import { renderHook } from '@testing-library/react';
import type { FC, PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState, PassflowContext, type PassflowContextType } from '../../context/passflow-context';
import { useProvider } from '../use-provider';

// Mock window.location.origin
const mockOrigin = 'https://app.example.com';
Object.defineProperty(window, 'location', {
  value: {
    origin: mockOrigin,
    href: `${mockOrigin}/`,
  },
  writable: true,
});

describe('useProvider', () => {
  const createMockPassflow = () => ({
    federatedAuthWithPopup: vi.fn(),
    federatedAuthWithRedirect: vi.fn(),
    ssoWithRedirect: vi.fn(),
  });

  let mockPassflow: ReturnType<typeof createMockPassflow>;
  let mockContext: PassflowContextType;

  beforeEach(() => {
    mockPassflow = createMockPassflow();
    mockContext = {
      state: {
        ...initialState,
        scopes: ['openid', 'profile'],
      },
      dispatch: vi.fn(),
      passflow: mockPassflow as any,
    };
    vi.clearAllMocks();
  });

  const createWrapper =
    (contextValue: PassflowContextType): FC<PropsWithChildren> =>
    ({ children }) => <PassflowContext.Provider value={contextValue}>{children}</PassflowContext.Provider>;

  it.each([
    ['federatedWithPopup', 'federatedAuthWithPopup'],
    ['federatedWithRedirect', 'federatedAuthWithRedirect'],
  ] as const)('REQ-13 forwards the agent option via %s', (action, method) => {
    const { result } = renderHook(() => useProvider(), { wrapper: createWrapper(mockContext) });
    result.current[action]('google' as Parameters<typeof result.current.federatedWithRedirect>[0], 'invite-fixture', {
      agentTool: true,
    });
    expect(mockPassflow[method].mock.calls[0]?.[0]).toMatchObject({ provider: 'google', invite_token: 'invite-fixture' });
    expect(mockPassflow[method].mock.calls[0]?.at(-1)?.agentTool).toBe(true);
  });

  describe('federatedWithPopup', () => {
    it('calls federatedAuthWithPopup with correct provider', () => {
      const { result } = renderHook(() => useProvider(), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithPopup('google' as any);

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'google',
        }),
        undefined,
      );
    });

    it('includes redirect_url when provided as full URL', () => {
      const { result } = renderHook(() => useProvider('https://callback.example.com/auth'), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithPopup('google' as any);

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledWith(
        expect.objectContaining({
          redirect_url: 'https://callback.example.com/auth',
        }),
        undefined,
      );
    });

    it('prepends origin to relative redirect_url with leading slash', () => {
      const { result } = renderHook(() => useProvider('/callback'), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithPopup('google' as any);

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledWith(
        expect.objectContaining({
          redirect_url: `${mockOrigin}/callback`,
        }),
        undefined,
      );
    });

    it('prepends origin to relative redirect_url without leading slash', () => {
      const { result } = renderHook(() => useProvider('callback'), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithPopup('google' as any);

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledWith(
        expect.objectContaining({
          redirect_url: `${mockOrigin}/callback`,
        }),
        undefined,
      );
    });

    it.each(['com.example.app://callback', '//other.example.com/callback'])('sends %s as it is', (redirectUrl) => {
      const { result } = renderHook(() => useProvider(redirectUrl), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithPopup('google' as any);

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledWith(
        expect.objectContaining({ redirect_url: redirectUrl }),
        undefined,
      );
    });

    it('includes invite_token when provided', () => {
      const { result } = renderHook(() => useProvider(), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithPopup('google' as any, 'invite-123');

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledWith(
        expect.objectContaining({
          invite_token: 'invite-123',
        }),
        undefined,
      );
    });

    it('includes scopes from context', () => {
      const { result } = renderHook(() => useProvider(), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithPopup('google' as any);

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledWith(
        expect.objectContaining({
          scopes: ['openid', 'profile'],
        }),
        undefined,
      );
    });

    it('includes create_tenant when specified', () => {
      const { result } = renderHook(() => useProvider(undefined, true), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithPopup('github' as any);

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledWith(
        expect.objectContaining({
          create_tenant: true,
        }),
        undefined,
      );
    });

    it('works with different providers', () => {
      const providers = ['google', 'github', 'microsoft', 'apple'] as const;

      const { result } = renderHook(() => useProvider(), {
        wrapper: createWrapper(mockContext),
      });

      for (const provider of providers) {
        result.current.federatedWithPopup(provider as unknown as FederatedProviderType);
      }

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledTimes(4);
    });
  });

  describe('federatedWithRedirect', () => {
    it('calls federatedAuthWithRedirect with correct provider', () => {
      const { result } = renderHook(() => useProvider(), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithRedirect('google' as any);

      expect(mockPassflow.federatedAuthWithRedirect).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'google',
        }),
        undefined,
      );
    });

    it('includes redirect_url when provided', () => {
      const { result } = renderHook(() => useProvider('https://callback.example.com'), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithRedirect('github' as any);

      expect(mockPassflow.federatedAuthWithRedirect).toHaveBeenCalledWith(
        expect.objectContaining({
          redirect_url: 'https://callback.example.com',
        }),
        undefined,
      );
    });

    it('includes invite_token when provided', () => {
      const { result } = renderHook(() => useProvider(), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithRedirect('microsoft' as any, 'invite-456');

      expect(mockPassflow.federatedAuthWithRedirect).toHaveBeenCalledWith(
        expect.objectContaining({
          invite_token: 'invite-456',
        }),
        undefined,
      );
    });

    it('includes create_tenant when specified', () => {
      const { result } = renderHook(() => useProvider(undefined, true), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithRedirect('apple' as any);

      expect(mockPassflow.federatedAuthWithRedirect).toHaveBeenCalledWith(
        expect.objectContaining({
          create_tenant: true,
        }),
        undefined,
      );
    });
  });

  describe('ssoWithRedirect', () => {
    const start = (
      hook: Parameters<typeof useProvider> = [],
      more?: Parameters<ReturnType<typeof useProvider>['ssoWithRedirect']>[1],
      context = mockContext,
    ) => {
      const { result } = renderHook(() => useProvider(...hook), { wrapper: createWrapper(context) });
      result.current.ssoWithRedirect('conn-okta', more);
      expect(mockPassflow.ssoWithRedirect).toHaveBeenCalledTimes(1);
      return mockPassflow.ssoWithRedirect.mock.calls[0]!;
    };

    it('names the connection, and no provider or login hint', () => {
      const [payload] = start();
      expect(payload).toMatchObject({ connection_id: 'conn-okta', scopes: ['openid', 'profile'] });
      expect(payload).not.toHaveProperty('provider');
      expect(payload).not.toHaveProperty('login_hint');
      expect(mockPassflow.federatedAuthWithRedirect).not.toHaveBeenCalled();
    });

    it('returns to the address of a federated start', () => {
      expect(start(['/callback'])[0].redirect_url).toBe(`${mockOrigin}/callback`);
    });

    it('returns to its own address when it is given one', () => {
      const redirectUrl = 'https://app.example.com/web/sso/conn-okta?appid=app-1';
      expect(start(['/callback'], { redirectUrl })[0].redirect_url).toBe(redirectUrl);
    });

    it('sends the typed email as the login hint', () => {
      expect(start([], { loginHint: 'ada@corp.example' })[0].login_hint).toBe('ada@corp.example');
    });

    it('carries the invitation and the agent option', () => {
      const [payload, options] = start([], { inviteToken: 'invite-1', options: { agentTool: true } });
      expect(payload.invite_token).toBe('invite-1');
      expect(options).toMatchObject({ agentTool: true });
    });

    it('carries the parent sign-in of the address and the state of a hand-off', () => {
      const location = window.location as { search?: string };
      location.search = '?appid=app-1&parent_challenge_id=parent-1';
      const handOff = { scopes: ['openid', 'email'], state: 'app-state' };
      const state = { ...initialState, appSettings: { pkce_enabled: false } as never, handOff };
      const [payload] = start([], undefined, { ...mockContext, state });
      location.search = '';
      expect(payload).toMatchObject({ parent_challenge_id: 'parent-1', scopes: handOff.scopes, state: handOff.state });
    });
  });

  describe('hosted login', () => {
    const signInScopes = ['openid', 'profile', 'offline'];
    const hostedContext = (state: Partial<PassflowContextType['state']>): PassflowContextType => ({
      ...mockContext,
      state: { ...initialState, scopes: signInScopes, ...state },
    });
    const payloadOf = (context: PassflowContextType) => {
      const { result } = renderHook(() => useProvider(), { wrapper: createWrapper(context) });
      result.current.federatedWithRedirect('google' as any);
      return mockPassflow.federatedAuthWithRedirect.mock.calls[0][0];
    };

    afterEach(() => {
      (window.location as { search?: string }).search = '';
    });

    it('carries the parent sign-in from the URL', () => {
      (window.location as { search?: string }).search = '?appid=app-1&parent_challenge_id=parent-1';

      expect(payloadOf(mockContext).parent_challenge_id).toBe('parent-1');
    });

    it('Simple app with a hand-off: exactly the hand-off scopes, and the app state', () => {
      const payload = payloadOf(
        hostedContext({
          appSettings: { pkce_enabled: false } as never,
          handOff: { scopes: ['openid', 'email'], state: 'app-state' },
        }),
        undefined,
      );

      expect(payload.scopes).toEqual(['openid', 'email']);
      expect(payload.state).toBe('app-state');
    });

    it('Simple app with a hand-off and no requested scopes: the default hand-off scopes', () => {
      const payload = payloadOf(hostedContext({ appSettings: { pkce_enabled: false } as never, handOff: {} }));

      expect(payload.scopes).toEqual(['openid', 'profile']);
    });

    it('SDK app with a hand-off: the sign-in scopes, and no state', () => {
      const payload = payloadOf(
        hostedContext({
          appSettings: { pkce_enabled: true } as never,
          handOff: { scopes: ['openid', 'email'], state: 'app-state' },
        }),
        undefined,
      );

      expect(payload.scopes).toEqual(signInScopes);
      expect(Object.keys(payload)).not.toContain('state');
    });

    it('mode not loaded yet, with a hand-off: the hand-off scopes, and no state', () => {
      const payload = payloadOf(hostedContext({ appSettings: null, handOff: { scopes: ['openid'], state: 'app-state' } }));

      expect(payload.scopes).toEqual(['openid']);
      expect(Object.keys(payload)).not.toContain('state');
    });

    it('without a hand-off: the state scopes, as before', () => {
      const payload = payloadOf(hostedContext({ appSettings: { pkce_enabled: false } as never }));

      expect(payload.scopes).toEqual(signInScopes);
      expect(Object.keys(payload)).not.toContain('state');
    });
  });

  describe('edge cases', () => {
    it('handles empty redirect_url', () => {
      const { result } = renderHook(() => useProvider(''), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithPopup('google' as any);

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledWith(
        expect.objectContaining({
          redirect_url: '',
        }),
        undefined,
      );
    });

    it('handles undefined scopes in context', () => {
      const contextWithoutScopes = {
        ...mockContext,
        state: { ...initialState, scopes: undefined },
      };

      const { result } = renderHook(() => useProvider(), {
        wrapper: createWrapper(contextWithoutScopes),
      });

      result.current.federatedWithPopup('google' as any);

      expect(mockPassflow.federatedAuthWithPopup.mock.calls[0][0]).not.toHaveProperty('scopes');
    });

    it('sends no keys for values it does not have', () => {
      const contextWithoutScopes = { ...mockContext, state: { ...initialState, scopes: undefined } };
      const { result } = renderHook(() => useProvider(), { wrapper: createWrapper(contextWithoutScopes) });

      result.current.federatedWithRedirect('google' as any);

      const payload = mockPassflow.federatedAuthWithRedirect.mock.calls[0][0];
      expect(Object.keys(payload)).not.toContain('scopes');
      expect(Object.keys(payload)).not.toContain('state');
      expect(Object.keys(payload)).not.toContain('parent_challenge_id');
    });

    it('handles undefined invite_token', () => {
      const { result } = renderHook(() => useProvider(), {
        wrapper: createWrapper(mockContext),
      });

      result.current.federatedWithPopup('google' as any, undefined);

      expect(mockPassflow.federatedAuthWithPopup).toHaveBeenCalledWith(
        expect.objectContaining({
          invite_token: undefined,
        }),
        undefined,
      );
    });
  });
});
