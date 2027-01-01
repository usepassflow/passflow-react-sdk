import type { Passflow } from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import type { FC, PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  initialState,
  NavigationContext,
  type NavigationContextType,
  PassflowContext,
  type PassflowContextType,
} from '@/context';
import { afterPasswordReset } from '@/utils/after-password-reset';
import { useSignInEnding } from '../use-sign-in-ending';

const KEPT = '/orders?id=7';
const checkRedirectUrl = vi.fn();
let navigate: ReturnType<typeof vi.fn>;
let gate: NavigationContextType['gate'];

const Providers: FC<PropsWithChildren> = ({ children }) => {
  const passflow = { checkRedirectUrl, getAppSettings: vi.fn() } as unknown as Passflow;
  const navigation = { navigate, setNavigate: vi.fn(), router: 'default', signInPath: '/signin', gate } as never;
  return (
    <PassflowContext.Provider value={{ state: initialState, dispatch: vi.fn(), passflow } as PassflowContextType}>
      <NavigationContext.Provider value={navigation}>{children}</NavigationContext.Provider>
    </PassflowContext.Provider>
  );
};

const finish = async (...args: Parameters<ReturnType<typeof useSignInEnding>['finishSignIn']>) => {
  const { result } = renderHook(() => useSignInEnding(), { wrapper: Providers });
  await act(() => result.current.finishSignIn(...args));
  return result;
};

beforeEach(() => {
  navigate = vi.fn();
  gate = undefined;
  checkRedirectUrl.mockReset();
  afterPasswordReset.current = KEPT;
});

afterEach(() => {
  afterPasswordReset.current = undefined;
  window.history.replaceState(null, '', '/');
});

describe('the login after a password reset', () => {
  it('goes to the address of the reset before the page and app defaults, and only once', async () => {
    await finish('/page-default', '/app-default');
    expect(navigate).toHaveBeenLastCalledWith({ to: KEPT, replace: true });

    await finish('/page-default', '/app-default');
    expect(navigate).toHaveBeenLastCalledWith({ to: '/page-default', replace: true });
  });

  it('goes to the page the visitor asked for first, and forgets the address', async () => {
    gate = { pathPrefix: '', redirectUrl: '/', takeAskedPage: () => '/asked', signInAgain: vi.fn() };
    await finish('/page-default');
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: '/asked', replace: true });
    expect(afterPasswordReset.current).toBeUndefined();
  });

  it('asks the server about an address on another origin, and a refused one is not followed', async () => {
    afterPasswordReset.current = 'https://other.example.com/after';
    checkRedirectUrl.mockRejectedValue({ id: 'error.app.redirect.url.not.registered' });
    const result = await finish(undefined, '/app-default');
    expect(checkRedirectUrl).toHaveBeenCalledExactlyOnceWith('https://other.example.com/after');
    expect(result.current.ending).toBe('refused');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('is not used for a join', async () => {
    await finish('/invited', undefined, { joined: true });
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: '/invited', replace: true });
    expect(afterPasswordReset.current).toBeUndefined();
  });

  it('is not used for a login that an invitation asked for', async () => {
    window.history.replaceState(null, '', '/signin?invite_token=invitation');
    await finish('/invited');
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: '/invited', replace: true });
    expect(afterPasswordReset.current).toBeUndefined();
  });
});
