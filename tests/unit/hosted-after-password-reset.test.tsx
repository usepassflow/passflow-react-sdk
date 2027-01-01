import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAuth } from '@/hooks/use-auth';
import { useSignInEnding } from '@/hooks/use-sign-in-ending';
import { afterPasswordReset } from '@/utils/after-password-reset';
import { flow } from './support/hosted-flow';
import { calls, openPage, settings } from './support/hosted-page';

const own = '/web/keys';
const kept = 'https://app.example/after';
const check = '/auth/redirect/check';

async function ready(target?: string) {
  const net = openPage('/web/signin');
  const { result } = renderHook(() => ({ ...useSignInEnding(), auth: useAuth() }), { wrapper: flow(target) });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current.auth.isSignedIn).toBe(true));
  net.endpoints.set(check, { data: { redirect_url: kept } });
  const finish = (...args: Parameters<typeof result.current.finishSignIn>) => act(() => result.current.finishSignIn(...args));
  return { net, result, finish };
}

beforeEach(() => {
  afterPasswordReset.current = kept;
});
afterEach(() => {
  afterPasswordReset.current = undefined;
});

describe('the login on the hosted page after a password reset', () => {
  it('goes to the address of the reset, checked by the server, when nothing else names one', async () => {
    const { net, finish } = await ready();
    await finish();
    expect(calls(net, check).map(({ body }) => body.redirect_url)).toEqual([kept]);
    expect(net.forwards).toEqual([kept]);
    expect(afterPasswordReset.current).toBeUndefined();
  });

  it('goes where the login request says first', async () => {
    const { net, finish } = await ready(own);
    await finish();
    expect(net.forwards).toEqual([location.origin + own]);
    expect(calls(net, check)).toEqual([]);
    expect(afterPasswordReset.current).toBeUndefined();
  });

  it("goes where the server's answer says first", async () => {
    const { net, finish } = await ready();
    await finish(own, undefined, { issued: true });
    expect(net.forwards).toEqual([location.origin + own]);
  });

  it('does not follow an unsafe address', async () => {
    afterPasswordReset.current = 'javascript:alert(1)';
    const { net, result, finish } = await ready();
    await finish();
    expect(result.current.ending).toBe('refused');
    expect(net.forwards).toEqual([]);
  });

  it('is not used for a join', async () => {
    const { net, finish } = await ready();
    await finish(undefined, undefined, { issued: true, joined: true });
    expect(net.forwards).toEqual([]);
    expect(calls(net, check)).toEqual([]);
  });
});
