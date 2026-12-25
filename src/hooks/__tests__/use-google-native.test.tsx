import type {
  AppSettings,
  Passflow,
  PassflowAuthOptions,
  PassflowFederatedAuthPayload,
  PassflowGoogleNativePayload,
} from '@passflow/core';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PassflowContextType } from '@/context';
import type { GoogleNativeResult } from '../use-google-native';

const appId = 'picker-app';
const key = `passflow_last_sign_in_method_${appId}`;
const redirect = 'https://client.example.test/done';
const scopes = ['openid', 'email'];
const tokenAnswer = { access_token: 'test-access' };
const copy = "We couldn't sign you in with Google. Try again or use another sign-in method.";
const google = {
  client_id: 'client',
  fedcm_active_config_url: 'https://idp.test/active',
  fedcm_passive_config_url: 'https://idp.test/passive',
  token_delivery: 'json_body',
};
const signal = () => new AbortController().signal;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
function core() {
  const nativeRequests: PassflowGoogleNativePayload[] = [];
  const redirects: { payload: PassflowFederatedAuthPayload; options?: PassflowAuthOptions }[] = [];
  const nativeAnswer = vi.fn().mockResolvedValue(tokenAnswer);
  const navigate = vi.fn();
  return {
    nativeRequests,
    redirects,
    nativeAnswer,
    navigate,
    googleNativeAvailable: vi.fn().mockResolvedValue(true),
    googleNativeSignIn(payload: PassflowGoogleNativePayload, options?: PassflowAuthOptions) {
      nativeRequests.push(payload);
      return nativeAnswer(payload, options);
    },
    federatedAuthWithRedirect(payload: PassflowFederatedAuthPayload, options?: PassflowAuthOptions) {
      redirects.push({ payload, options });
      return navigate(payload, options);
    },
    isTwoFactorVerificationRequired: vi.fn().mockReturnValue(false),
    getDeliveryMode: () => 'json_body',
    getAppSettings: vi.fn().mockResolvedValue({ google }),
    getPasswordPolicySettings: vi.fn().mockResolvedValue(null),
  };
}
let modules: typeof import('../use-google-native');
let context: typeof import('@/context');
let sdk: typeof import('@passflow/core');
beforeEach(async () => {
  vi.resetModules();
  [modules, context, sdk] = await Promise.all([import('../use-google-native'), import('@/context'), import('@passflow/core')]);
  localStorage.clear();
  window.history.replaceState(null, '', '/signin');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

function mount({
  search = '',
  settings = {},
  override = {},
  instance = core(),
}: {
  search?: string;
  settings?: Record<string, unknown>;
  override?: Partial<PassflowContextType>;
  instance?: ReturnType<typeof core>;
} = {}) {
  window.history.replaceState(null, '', `/signin${search}`);
  let value: PassflowContextType = {
    passflow: instance as unknown as Passflow,
    dispatch: vi.fn(),
    state: {
      ...context.initialState,
      appId,
      scopes,
      url: window.location.origin,
      handOff: { scopes, state: new URLSearchParams(search).get('state') ?? undefined },
      appSettings: { google, ...settings } as unknown as AppSettings,
    },
    ...override,
  };
  const { result, rerender } = renderHook(() => modules.useGoogleNative(redirect, true), {
    wrapper: ({ children }: PropsWithChildren) => (
      <context.PassflowContext.Provider value={value}>{children}</context.PassflowContext.Provider>
    ),
  });
  const update = (patch: Partial<PassflowContextType>) => {
    value = { ...value, ...patch };
    rerender();
  };
  const click = (invite?: string, options?: { agentTool: true }) => settled(() => result.current.signIn(invite, options));
  const auto = () => settled(() => result.current.autoSignIn(signal()));
  return {
    instance,
    result,
    update,
    click,
    auto,
    state: value.state,
    ready: () => waitFor(() => expect(result.current.available).toBe(true)),
  };
}
async function settled(action: () => Promise<GoogleNativeResult>) {
  let answer!: GoogleNativeResult;
  await act(async () => {
    answer = await action();
  });
  return answer;
}
const refusal = (id: string) =>
  new sdk.PassflowError({
    id,
    message: 'Message from the sign-in service.',
    status: 403,
    location: '/auth/federated/native',
    time: '2026-01-01T00:00:00Z',
  });

describe('REQ-1 REQ-5 REQ-10 availability and outgoing sign-in', () => {
  it.each([
    ['?appid=picker-app&parent_challenge_id=parent', undefined, true],
    ['?state=xyz', true, true],
    ['?state=xyz', undefined, true],
    ['?state=xyz', false, false],
    ['', false, true],
  ] as const)('hand-off %s, PKCE %s: native %s', async (search, pkce, available) => {
    const h = mount({ search, settings: pkce === undefined ? {} : { pkce_enabled: pkce } });
    await act(async () => {});
    expect(h.result.current.available).toBe(available);
    expect((await h.click()).status).toBe(available ? 'signed-in' : 'fallback');
    expect(h.instance.nativeRequests).toHaveLength(Number(available));
    expect(h.instance.redirects).toHaveLength(Number(!available));
    if (!available) expect(h.instance.redirects[0].payload).toMatchObject({ state: 'xyz' });
  });
  it('an answer that set no cookies and names no step is a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const h = mount();
    h.instance.nativeAnswer.mockResolvedValue({ token_delivery: 'cookie', cookies: [] });
    await h.ready();
    expect(await h.click()).toMatchObject({ status: 'failed', error: { message: copy } });
  });
  it('standalone invitation keeps the redirect and its token', async () => {
    const h = mount({ search: '?invite_token=join-me' });
    await act(async () => {});
    expect(h.result.current.available).toBe(false);
    expect(await h.click('join-me')).toEqual({ status: 'fallback' });
    expect(h.instance.redirects[0].payload).toMatchObject({ provider: 'google', invite_token: 'join-me' });
    expect(h.instance.nativeRequests).toEqual([]);
  });
  it('a parent invitation carries redirect, scopes, tenant and invite but no state or hint', async () => {
    const h = mount({ search: '?parent_challenge_id=p1&invite_token=i1' });
    await h.ready();
    await h.click('i1');
    const body = h.instance.nativeRequests[0];
    expect(body).toMatchObject({
      mode: 'active',
      redirect_url: redirect,
      scopes,
      create_tenant: true,
      invite_token: 'i1',
      parent_challenge_id: 'p1',
    });
    expect(body).not.toHaveProperty('state');
    expect(body).not.toHaveProperty('login_hint');
  });
  it.each(['error.api.token.parse.error', 'error.token.invalid.error'])(
    '%s names the invitation on a click and at page open, only when the request carried one',
    async (id) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      localStorage.setItem(key, 'google');
      const link = 'This invitation link is invalid or has expired.';
      for (const [search, invite, message] of [
        ['?parent_challenge_id=p1&invite_token=broken', 'broken', link],
        ['?parent_challenge_id=p1', undefined, copy],
      ] as const) {
        const instance = core();
        instance.nativeAnswer.mockImplementation(async (payload: PassflowGoogleNativePayload) => {
          payload.onToken?.();
          throw refusal(id);
        });
        const h = mount({ search, instance, override: { oidcParent: 'sign-in-form' } });
        await h.ready();
        const failed = { status: 'failed', error: { message, scope: 'form' } };
        expect(await h.auto()).toEqual(failed);
        expect(await h.click(invite)).toEqual(failed);
        expect(instance.nativeRequests.map((request) => request.invite_token)).toEqual([invite, invite]);
        cleanup();
      }
    },
  );
  it('agent option goes to the redirect even when the picker is available', async () => {
    const h = mount();
    await h.ready();
    expect(await h.click(undefined, { agentTool: true })).toEqual({ status: 'fallback' });
    expect(h.instance.redirects).toEqual([
      {
        payload: expect.objectContaining({ provider: 'google' }),
        options: { agentTool: true },
      },
    ]);
    expect(h.instance.nativeRequests).toEqual([]);
  });
  it('a click before the probe answers redirects; failure to start the redirect returns failed', async () => {
    const instance = core();
    const probe = deferred<boolean>();
    instance.googleNativeAvailable.mockReturnValue(probe.promise);
    const h = mount({ instance });
    expect(h.result.current.available).toBe(false);
    expect(await h.click()).toEqual({ status: 'fallback' });
    instance.navigate.mockImplementationOnce(() => {
      throw new Error('cannot start');
    });
    expect(await h.click()).toMatchObject({ status: 'failed', error: { scope: 'form', message: copy } });
    expect(instance.nativeRequests).toEqual([]);
    await act(async () => probe.resolve(true));
    await h.ready();
  });
  it.each(['opt-out', 'no settings'] as const)('%s takes effect on the next render', async (gate) => {
    const h = mount();
    await h.ready();
    h.update(gate === 'opt-out' ? { googleNative: false } : { state: { ...h.state, appSettings: null } });
    expect(h.result.current.available).toBe(false);
    expect(await h.click()).toEqual({ status: 'fallback' });
    expect(h.instance.nativeRequests).toEqual([]);
  });
  it.each(['closed', 'replaced'])('an obsolete probe cannot open a %s gate', async (why) => {
    const instance = core();
    const probe = deferred<boolean>();
    instance.googleNativeAvailable.mockReturnValue(probe.promise);
    const h = mount({ instance });
    const next = core();
    next.googleNativeAvailable.mockResolvedValue(false);
    h.update(why === 'closed' ? { googleNative: false } : { passflow: next as unknown as Passflow });
    await act(async () => probe.resolve(true));
    expect(h.result.current.available).toBe(false);
  });
});

describe('REQ-1 REQ-9 native result switch', () => {
  it.each([
    ['unsupported', 'activation lost'],
    ['unsupported', 'NotAllowedError'],
    ['unsupported', 'SecurityError'],
    ['unsupported', 'TypeError'],
    ['provider', 'IdentityCredentialError'],
    ['dismissed', 'NetworkError'],
  ] as const)('%s (%s) affects this click and the next one', async (reason, message) => {
    const h = mount();
    await h.ready();
    h.instance.nativeAnswer.mockRejectedValueOnce(new sdk.NativeSignInError(reason, message));
    expect(await h.click()).toEqual({ status: reason === 'dismissed' ? 'dismissed' : 'fallback' });
    const first = Number(reason !== 'dismissed');
    expect(h.instance.redirects).toHaveLength(first);
    expect(await h.click()).toEqual({ status: 'fallback' });
    expect(h.instance.redirects).toHaveLength(first + 1);
    expect(h.instance.nativeRequests).toHaveLength(1);
  });
  it.each([
    ['unlisted start', 'unknown.start', copy, false],
    ['unreachable (transport)', '', copy, false],
    [
      'unreachable (service)',
      'error.service.unavailable',
      'Passflow is temporarily unavailable. Please try again in a moment.',
      false,
    ],
    ['invalid token', 'error.federated.idtoken.invalid', copy, true],
    ['other complete refusal', 'unknown.complete', copy, false],
    ['restart', 'error.federated.native.start_again', 'Message from the sign-in service.', false],
    ['parent expired', 'error.auth.flow.parent.expired', 'This sign-in request has expired. Start again.', false],
  ] as const)('%s: fails without navigating', async (_, id, message, redirectNext) => {
    const h = mount();
    await h.ready();
    h.instance.nativeAnswer.mockRejectedValueOnce(id ? refusal(id) : new Error('offline'));
    expect(await h.click()).toMatchObject({
      status: 'failed',
      error: { scope: 'form', message, ...(id.includes('parent.') ? { startAgain: true } : {}) },
    });
    expect(h.instance.redirects).toEqual([]);
    expect((await h.click()).status).toBe(redirectNext ? 'fallback' : 'signed-in');
    expect(h.instance.nativeRequests).toHaveLength(redirectNext ? 1 : 2);
    expect(h.instance.redirects).toHaveLength(Number(redirectNext));
  });
  it.each([
    ['signed-in', tokenAnswer],
    ['signed-in', { redirect_url: 'https://rp.test/done' }],
    ['two-factor-required', { requires_2fa: true, tfa_token: 'factor' }],
    ['email-code-required', { email_verification_required: true, challenge_id: 'email-1', message: 'Check your email.' }],
  ] as const)('returns %s with the original answer %j', async (status, answer) => {
    const h = mount();
    await h.ready();
    h.instance.nativeAnswer.mockResolvedValue(answer);
    h.instance.isTwoFactorVerificationRequired.mockReturnValue(status === 'two-factor-required');
    expect(await h.click()).toEqual({ status, answer });
    expect(h.instance.redirects).toEqual([]);
  });
});

describe('REQ-2 REQ-3 REQ-4 page-open eligibility and token cut point', () => {
  beforeEach(() => localStorage.setItem(key, 'google'));
  it.each(['no key', 'other', 'human_only', 'opt-out', 'unsupported'])('does not start on %s', async (gate) => {
    if (gate === 'no key') localStorage.removeItem(key);
    if (gate === 'other') localStorage.setItem(key, 'other');
    const instance = core();
    if (gate === 'unsupported') instance.googleNativeAvailable.mockResolvedValue(false);
    const h = mount({
      instance,
      settings: { bot_mode: gate === 'human_only' ? gate : 'bot_friendly' },
      override: { googleNative: gate !== 'opt-out' },
    });
    await act(async () => {});
    expect(await h.auto()).toEqual({ status: 'none' });
    expect(h.instance.nativeRequests).toEqual([]);
    expect(h.instance.redirects).toEqual([]);
  });
  it.each(['landed', '2fa', 'deciding', 'form-only', 'sign-in-form', 'none'] as const)(
    'click and automatic availability on %s',
    async (gate) => {
      const parent = gate === 'deciding' || gate === 'sign-in-form' || gate === 'form-only';
      const instance = core();
      instance.isTwoFactorVerificationRequired.mockReturnValue(gate === '2fa');
      const h = mount({
        instance,
        search: parent ? '?parent_challenge_id=p1' : '',
        override: { landed: gate === 'landed', oidcParent: parent ? gate : 'none' },
      });
      await h.ready();
      const allowed = gate === 'none' || gate === 'sign-in-form';
      expect(h.result.current.autoAvailable).toBe(allowed);
      expect((await h.auto()).status).toBe(allowed ? 'signed-in' : 'none');
      expect(instance.nativeRequests).toHaveLength(Number(allowed));
    },
  );
  it.each(['refusal', 'dismissed', 'provider', 'abort'] as const)(
    'a pre-token %s stays silent and does not change the next click',
    async (reason) => {
      const h = mount();
      await h.ready();
      h.instance.nativeAnswer.mockRejectedValueOnce(
        reason === 'refusal'
          ? refusal('unknown')
          : reason === 'abort'
            ? new DOMException('Aborted', 'AbortError')
            : new sdk.NativeSignInError(reason),
      );
      expect(await h.auto()).toEqual({ status: 'none' });
      expect(h.instance.redirects).toEqual([]);
      expect((await h.click()).status).toBe('signed-in');
      expect(h.instance.nativeRequests.map((p) => p.mode)).toEqual(['passive', 'active']);
    },
  );
  it('a click locks immediately; neither a click nor page open can join it', async () => {
    const h = mount();
    await h.ready();
    const hold = deferred<typeof tokenAnswer>();
    h.instance.nativeAnswer.mockReturnValue(hold.promise);
    let first!: Promise<GoogleNativeResult>;
    act(() => {
      first = h.result.current.signIn();
      expect(h.result.current.isPending()).toBe(true);
    });
    expect(h.result.current.pending).toBe(true);
    expect(await h.click()).toEqual({ status: 'none' });
    expect(await h.auto()).toEqual({ status: 'none' });
    expect(h.instance.nativeRequests).toHaveLength(1);
    await act(async () => {
      hold.resolve(tokenAnswer);
      await first;
    });
    expect(h.result.current.pending).toBe(false);
    expect(h.result.current.isPending()).toBe(false);
  });
  it.each(['cancel', 'click', 'external abort'] as const)('%s wins before a token, even in the same tick', async (action) => {
    const h = mount();
    await h.ready();
    const picker = deferred<void>();
    const completions: string[] = [];
    const controller = new AbortController();
    h.instance.nativeAnswer.mockImplementationOnce(async (p: PassflowGoogleNativePayload) => {
      await picker.promise;
      if (p.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      p.onToken?.();
      completions.push('token');
      return tokenAnswer;
    });
    const passive = h.result.current.autoSignIn(controller.signal);
    const p = h.instance.nativeRequests[0];
    expect(p.mode).toBe('passive');
    expect(p.signal?.aborted).toBe(false);
    expect(h.result.current.isPending()).toBe(false);
    expect(await h.auto()).toEqual({ status: 'none' });
    expect(h.instance.nativeRequests).toHaveLength(1);
    await act(async () => {
      picker.resolve();
      if (action === 'cancel') h.result.current.cancelAuto();
      else if (action === 'click') expect((await h.result.current.signIn()).status).toBe('signed-in');
      else controller.abort();
    });
    expect(p.signal?.aborted).toBe(true);
    expect(await passive).toEqual({ status: 'none' });
    expect(completions).toEqual([]);
    if (action !== 'external abort') expect(await h.auto()).toEqual({ status: 'none' });
    expect(h.instance.nativeRequests).toHaveLength(action === 'click' ? 2 : 1);
    expect(h.instance.redirects).toEqual([]);
  });
  it.each([true, false])(
    'once passive owns the token, only its completion determines the result (refusal=%s)',
    async (refused) => {
      const h = mount();
      await h.ready();
      const hold = deferred<void>();
      h.instance.nativeAnswer.mockImplementationOnce(async (p: PassflowGoogleNativePayload) => {
        p.onToken?.();
        await hold.promise;
        if (refused) throw refusal('unlisted');
        return tokenAnswer;
      });
      let attempt!: Promise<GoogleNativeResult>;
      act(() => {
        attempt = h.result.current.autoSignIn(signal());
      });
      expect(h.result.current.pending).toBe(true);
      expect(h.result.current.isPending()).toBe(true);
      h.update({ googleNative: false });
      h.update({ googleNative: true });
      await h.ready();
      expect(await h.auto()).toEqual({ status: 'none' });
      expect(await h.click()).toEqual({ status: 'none' });
      act(() => h.result.current.cancelAuto());
      expect(h.result.current.isPending()).toBe(true);
      await act(async () => {
        hold.resolve();
        await attempt;
      });
      expect(await attempt).toMatchObject(
        refused ? { status: 'failed', error: { message: copy } } : { status: 'signed-in', answer: tokenAnswer },
      );
      expect(h.result.current.isPending()).toBe(false);
      expect(h.instance.nativeRequests).toHaveLength(1);
      expect(h.instance.redirects).toEqual([]);
    },
  );
});
