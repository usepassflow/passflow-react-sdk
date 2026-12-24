import { useSignInEnding } from '@passflow/react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { cookie, json, page, signIn, usePage } from '../../../tests/unit/support/cookie-page';
import { fragmentOf, TARGET, withoutFragment } from '../../../tests/unit/support/handoff-harness';

describe('Leaving after sign-in', () => {
  it.each([false, true])('keeps the cookie target exactly as given with PKCE enabled: %s', async (pkce) => {
    const net = page({ settings: { pkce_enabled: pkce } });
    const target = `${TARGET}&next=%2Fnotes#section=two`;
    if (pkce) {
      net.routes.set('/auth/login', { data: { code: 'login-code' } });
      net.routes.set('/auth/pkce_exchange', { data: cookie() });
    }
    net.routes.set('/auth/redirect/check', { data: { redirect_url: target } });
    const { result } = renderHook(() => ({ ...usePage(), ...useSignInEnding() }), { wrapper: net.Provider });
    const core = await signIn(result);
    expect(core.getParsedTokens()?.id_token?.sub).toBe('reader');

    await act(async () => {
      await result.current.finishSignIn(pkce ? target : null, pkce ? null : target);
    });

    await waitFor(() => expect(net.navigations).toEqual([target]));
  });

  it('still returns all three JSON tokens in the fragment with PKCE off', async () => {
    const net = page({ settings: { token_delivery: 'json_body', pkce_enabled: false } });
    const tokens = json();
    net.routes.set('/auth/login', { data: tokens });
    const { result } = renderHook(() => ({ ...usePage(), ...useSignInEnding() }), { wrapper: net.Provider });
    await signIn(result);
    await act(async () => {
      await result.current.finishSignIn(null, TARGET);
    });
    await waitFor(() => expect(net.navigations).toHaveLength(1));
    const destination = net.navigations[0]!;
    expect(withoutFragment(destination)).toBe(TARGET);
    for (const key of ['access_token', 'refresh_token', 'id_token'] as const) {
      expect(fragmentOf(destination).get(key)).toBe(tokens[key]);
    }
  });
});
