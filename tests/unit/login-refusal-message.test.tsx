import { useSignIn, useSignUp } from '@passflow/react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { credentials, page, ready, usePage } from './support/cookie-page';

const gate = 'error.api.login_gate.refused';
const hook = 'error.api.hook.denied';
const defaultGate = "You don't have access to this app.";
const defaultHook = 'This sign-in was refused.';

describe('JSON login refusal messages', () => {
  it.each([
    { variant: 'gate with an empty message', id: gate, message: '', expected: defaultGate, signup: false },
    { variant: 'gate with no message', id: gate, message: undefined, expected: defaultGate, signup: true },
    { variant: 'hook with a blank message', id: hook, message: ' \t ', expected: defaultHook, signup: false },
    {
      variant: 'hook with translated text',
      id: hook,
      message: '  Adresse refusée par cette application.  ',
      expected: 'Adresse refusée par cette application.',
      signup: true,
    },
  ])('REQ-2 REQ-4: $variant exposes the right error through the public hook', async ({ id, message, expected, signup }) => {
    const net = page({ settings: { token_delivery: 'json_body' } });
    const path = signup ? '/auth/register' : '/auth/login';
    net.routes.set(path, {
      status: 403,
      data: {
        error: { id, status: 403, location: path, time: '2026-11-03T18:00:00Z', ...(message === undefined ? {} : { message }) },
      },
    });
    const { result } = renderHook(() => ({ ...usePage(), signIn: useSignIn(), signUp: useSignUp() }), {
      wrapper: net.Provider,
    });
    await ready(result);

    await act(async () => {
      if (signup) await result.current.signUp.fetch({ user: credentials }, 'password');
      else await result.current.signIn.fetch(credentials, 'password');
    });

    expect((signup ? result.current.signUp : result.current.signIn).error?.message).toBe(expected);
    expect(result.current.auth.isSignedIn).toBe(false);
    expect(net.calls(path)).toHaveLength(1);
  });
});
