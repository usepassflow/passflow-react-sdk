import { Passflow } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { authTokens, deferred, type HttpReply } from '@/components/provider/__tests__/support/federated-harness';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useAuth } from '@/hooks/use-auth';
import { usePassflow } from '@/hooks/use-passflow';
import { usePushEnrolment, type PushEnrolmentStatus } from '@/hooks/use-push-enrolment';
import { useUpgrade } from '@/hooks/use-upgrade';
import {
  accountApp, calls, failure, infoPath, openPage, person, provider, rebuiltSettings, settings, signedOut,
} from './support/hosted-page';
import { scenario } from './support/hosted-scenarios';

const devices = '/v2/user/2fa/trusted-devices';
const push = '/user/device/push';
const challenge = '/auth/device/challenge';
const key = '/app/settings';
const message = 'Your sign-in changed or could not be checked. Reopen this page.';
const known = { data: { devices: [{
  id: 'here', trusted: true, current: true, user_agent: 'browser', created_at: '2026-01-01T00:00:00Z',
  expires_at: '2099-01-01T00:00:00Z', push_approval: { registered_at: '2026-02-01T00:00:00Z' },
}] } };

function browser(subscribed: boolean) {
  const permission = deferred<NotificationPermission>();
  const changes: string[] = [];
  const data = { endpoint: 'https://push.example/me', keys: { auth: 'auth', p256dh: 'key' } };
  const subscription = {
    ...data, toJSON: () => data,
    unsubscribe: async () => { changes.push('unsubscribe'); return true; },
  };
  const registration = {
    active: { state: 'activated' },
    pushManager: {
      getSubscription: async () => subscribed ? subscription : null,
      subscribe: async () => { changes.push('subscribe'); return subscription; },
    },
  };
  const nav = Object.create(navigator);
  Object.defineProperty(nav, 'serviceWorker', {
    value: { getRegistration: async () => registration, register: async () => registration, ready: Promise.resolve(registration) },
  });
  vi.stubGlobal('navigator', nav);
  vi.stubGlobal('PushManager', class {});
  let asked = false;
  vi.stubGlobal('Notification', {
    permission: subscribed ? 'granted' : 'default',
    requestPermission: async () => {
      asked = true;
      return permission.promise;
    },
  });
  return {
    changes,
    async allow() {
      await waitFor(() => expect(asked).toBe(true));
      await act(async () => {
        vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
        permission.resolve('granted');
      });
    },
  };
}

const puts = (wire: Request[]) => wire.filter((request) => new URL(request.url).pathname === push);

function setup(options: {
  enrolled?: boolean;
  info?: HttpReply | Promise<HttpReply>;
  refusal?: 401 | 403;
  plain?: boolean;
  freshSignIn?: boolean;
  maxAge?: number;
  /** Only the first registration is refused. */
  once?: boolean;
  tokenMode?: boolean;
} = {}) {
  const net = openPage('/web/push-enrolment', '', options.info, !options.tokenMode);
  net.endpoints.set(devices, known);
  net.endpoints.set('/v2/user/2fa/methods', {
    data: { registered_methods: [{ method: 'totp', reaches_acr_max: '2', requires_prepare: false }], total_count: 1 },
  });
  net.endpoints.set('/user/2fa/status', { data: { enabled: true, totp_digits: 6 } });
  const device = browser(!!options.enrolled);
  vi.spyOn(Passflow.prototype, 'devicePushProof').mockResolvedValue('browser-proof');
  const wire: Request[] = [];
  const original = fetch;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(typeof input === 'string' ? new URL(input, location.href) : input, init);
    const path = new URL(request.url).pathname;
    if (path === key && request.headers.get('X-Passflow-ClientID') === accountApp) {
      wire.push(request);
      return Response.json({ push: { webpush_vapid_public_key: 'AQID' } });
    }
    if (path === challenge) {
      wire.push(request);
      return Response.json({ challenge: 'proof-challenge' });
    }
    if (path !== push) return original(input, init);
    wire.push(request);
    if (!options.refusal || (options.once && puts(wire).length > 1)) return new Response(null, { status: 204 });
    const id = options.plain ? 'error.device.key.reused' : 'error.2fa.push.step_up_required';
    const headers = new Headers();
    if (!options.plain) {
      headers.set('WWW-Authenticate', `Bearer error="insufficient_user_authentication", acr_values="2", max_age=${options.maxAge ?? 600}`);
    }
    const body = options.freshSignIn
      ? { error: 'upgrade_required', sign_in_required: true, available_factors: [] }
      : { error: { id, status: options.refusal } };
    return Response.json(body, { status: options.refusal, headers });
  });
  const events: string[] = [];
  const prompts: string[] = [];
  const { result } = renderHook(() => {
    useAppSettings();
    const upgrade = useUpgrade();
    useLayoutEffect(() => { prompts.push(upgrade.status); }, [upgrade.status]);
    return {
      ...usePushEnrolment('/worker.js'), core: usePassflow(), auth: useAuth(), upgrade,
    };
  }, {
    wrapper: provider({
      hostedSession: options.tokenMode ? undefined : true,
      signInRequired: !options.tokenMode,
      upgrade: { renderDialog: () => null, onSignInRequired: () => { events.push('sign-in'); } },
    }),
  });
  const ready = async (kind: PushEnrolmentStatus['kind'] = options.enrolled ? 'enrolled' : 'idle') => {
    if (options.tokenMode) {
      act(() => result.current.core.setTokens(authTokens()));
      await net.releaseSettings({ ...settings(net), push: { webpush_vapid_public_key: 'AQID' } });
    } else {
      await net.releaseSettings(settings(net));
    }
    await waitFor(() => expect(result.current.status.kind).toBe(kind));
  };
  return { net, result, ready, device, events, wire, prompts };
}

describe(scenario('Push account headers'), () => {
  it('uses the account app and cookie proof for settings, challenge and registration', async () => {
    const { result, ready, device, wire } = setup();
    await ready();
    act(() => result.current.turnOn());
    await device.allow();
    await waitFor(() => expect(result.current.status.kind).toBe('enrolled'));
    expect(wire.map((r) => [r.method, new URL(r.url).pathname])).toEqual([
      ['GET', key], ['POST', challenge], ['PUT', push],
    ]);
    for (const request of wire) {
      expect(request.credentials).toBe('include');
      expect(request.headers.get('X-Passflow-ClientID')).toBe(accountApp);
      expect(request.headers.get('X-Passflow-CSRF')).toBe('1');
      expect(request.headers.get('X-Passflow-DeviceID')).toBe(result.current.core.getDeviceId());
      expect(request.headers.has('Authorization')).toBe(false);
    }
  });

  it('is unavailable when the account has no app', async () => {
    const { net, result, wire } = setup({ info: person('reader', '1', null) });
    await net.releaseSettings(settings(net));
    await waitFor(() => expect(result.current.auth.isSignedIn).toBe(true));
    await waitFor(() => expect(result.current.status.kind).toBe('unavailable'));
    expect(wire).toEqual([]);
  });
});

it(scenario('Push key after rebuild') + ': waits for the new account and reads the key once', async () => {
  const first = deferred<HttpReply>();
  const next = deferred<HttpReply>();
  const { net, result, wire } = setup({ info: first.promise });
  const original = result.current.core;
  await waitFor(() => expect(calls(net, infoPath)).toHaveLength(1));
  net.endpoints.set(infoPath, next.promise);
  await net.releaseSettings(rebuiltSettings(net));
  await waitFor(() => expect(result.current.core).not.toBe(original));
  await waitFor(() => expect(calls(net, infoPath)).toHaveLength(2));
  await act(async () => { first.resolve(person('older')); });
  expect(wire).toEqual([]);
  await act(async () => { next.resolve(person()); });
  await waitFor(() => expect(result.current.status.kind).toBe('idle'));
  expect(wire.map((r) => new URL(r.url).pathname)).toEqual([key]);
});

describe(scenario('Push challenge'), () => {
  it.each([401, 403] as const)('opens the prompt for a challenged %s', async (refusal) => {
    const { result, ready, device } = setup({ refusal });
    await ready();
    act(() => result.current.turnOn());
    await device.allow();
    await waitFor(() => expect(result.current.upgrade.status).toBe('challenged'));
    expect(result.current.upgrade.factorTypes).toEqual(['totp']);
    act(() => result.current.upgrade.cancel());
  });

  it('asks for a fresh sign-in once without opening a factor prompt or repeating registration', async () => {
    const { net, result, ready, device, events, prompts, wire } = setup({ refusal: 403, freshSignIn: true });
    await ready();
    act(() => result.current.turnOn());
    await device.allow();
    await waitFor(() => expect(events).toEqual(['sign-in']));
    expect(prompts).not.toContain('challenged');
    expect(result.current.upgrade.status).not.toBe('challenged');
    expect(calls(net, '/auth/session/upgrade/start')).toEqual([]);
    expect(calls(net, '/auth/session/upgrade')).toEqual([]);
    expect(wire.map((r) => new URL(r.url).pathname)).toEqual([key, challenge, push]);
    expect(net.forwards).toEqual([]);
  });

  it('stops without retry when another person answers the session read after step-up', async () => {
    const { net, result, ready, device, events, wire } = setup({ refusal: 403 });
    await ready();
    act(() => result.current.turnOn());
    await device.allow();
    await waitFor(() => expect(result.current.upgrade.status).toBe('challenged'));
    expect(result.current.upgrade.factorTypes).toEqual(['totp']);
    const commit = '/auth/session/upgrade';
    const before = calls(net, infoPath).length;
    const read = deferred<HttpReply>();
    net.endpoints.set(commit, { status: 204, data: undefined });
    net.endpoints.set(infoPath, read.promise);
    act(() => result.current.upgrade.selectFactor('totp'));
    act(() => result.current.upgrade.submit('123456'));
    await waitFor(() => expect(calls(net, commit)).toHaveLength(1));
    await waitFor(() => expect(calls(net, infoPath)).toHaveLength(before + 1));
    expect(wire.map((r) => new URL(r.url).pathname)).toEqual([key, challenge, push]);

    await act(async () => { read.resolve(person('other', '2')); });
    await waitFor(() => expect(result.current.status).toMatchObject({ kind: 'error', message, canRetry: false }));
    expect(result.current.upgrade.status).not.toBe('challenged');
    expect(events).toEqual([]);
    expect(wire.map((r) => new URL(r.url).pathname)).toEqual([key, challenge, push]);
    expect(net.forwards).toEqual([]);
  });

  it.each([600, 90])('without hostedSession preserves the requested acr and max age of %s seconds', async (maxAge) => {
    const { net, result, ready, device, wire } = setup({ tokenMode: true, refusal: 403, maxAge });
    await ready();
    expect(result.current.core.hostedSession).toBeUndefined();
    act(() => result.current.turnOn());
    await device.allow();
    await waitFor(() => expect(result.current.upgrade.status).toBe('challenged'));
    expect(result.current.upgrade.challenge).toMatchObject({ acrValues: '2', maxAge });
    expect(calls(net, infoPath)).toEqual([]);
    expect(wire.map((r) => new URL(r.url).pathname)).toEqual([challenge, push]);
    act(() => result.current.upgrade.cancel());
  });

  it('does not challenge for an ordinary 401', async () => {
    const { result, ready, device, prompts, wire } = setup({ refusal: 401, plain: true });
    await ready();
    act(() => result.current.turnOn());
    await device.allow();
    await waitFor(() => {
      expect(wire.some((request) => new URL(request.url).pathname === push)).toBe(true);
      expect(result.current.status.kind).not.toBe('working');
    });
    expect(prompts).not.toContain('challenged');
  });
});

describe('Approvals on opening the page', () => {
  it('stays on when the answer never comes', async () => {
    const { net, ready } = setup({ enrolled: true });
    net.endpoints.set(devices, () => {
      throw new TypeError('Failed to fetch');
    });
    await ready();
    expect(calls(net, devices)).toHaveLength(1);
  });
});

function errorOf(status: PushEnrolmentStatus) {
  if (status.kind === 'error') return status.message;
  if (status.kind === 'enrolled' || status.kind === 'device-limit') return status.error;
  return undefined;
}

async function enterCode(net: ReturnType<typeof setup>['net'], result: ReturnType<typeof setup>['result']) {
  net.endpoints.set('/auth/session/upgrade', { status: 204, data: undefined });
  net.endpoints.set(infoPath, person('reader', '2'));
  act(() => result.current.upgrade.selectFactor('totp'));
  await act(async () => result.current.upgrade.submit('123456'));
}

describe(scenario('Same person before writing') + ' push registration', () => {
  it.each(['changes', 'ends'] as const)('sends no PUT when the session %s while the proof is pending', async (reason) => {
    const { net, result, ready, device, events, wire } = setup();
    await ready();
    const proof = deferred<string>();
    vi.mocked(Passflow.prototype.devicePushProof).mockReturnValueOnce(proof.promise);
    act(() => result.current.turnOn());
    await device.allow();
    await waitFor(() => expect(Passflow.prototype.devicePushProof).toHaveBeenCalledTimes(1));

    net.endpoints.set(infoPath, reason === 'ends' ? signedOut : person('other'));
    await act(async () => proof.resolve('late-proof'));
    await waitFor(() => expect(result.current.status.kind).not.toBe('working'));
    if (reason === 'ends') {
      expect(result.current.status).toEqual({ kind: 'idle' });
      expect(events).toEqual(['sign-in']);
    } else {
      expect(result.current.status).toEqual({ kind: 'error', message, canRetry: false });
      expect(events).toEqual([]);
    }
    expect(puts(wire)).toEqual([]);
  });

  it('sends no second PUT when the person changes while the second proof is pending', async () => {
    const { net, result, ready, device, wire } = setup({ refusal: 403, once: true });
    await ready();
    const proof = deferred<string>();
    vi.mocked(Passflow.prototype.devicePushProof)
      .mockResolvedValueOnce('first-proof')
      .mockReturnValueOnce(proof.promise);
    act(() => result.current.turnOn());
    await device.allow();
    await waitFor(() => expect(result.current.upgrade.status).toBe('challenged'));
    await enterCode(net, result);
    await waitFor(() => expect(Passflow.prototype.devicePushProof).toHaveBeenCalledTimes(2));

    net.endpoints.set(infoPath, person('other'));
    await act(async () => proof.resolve('late-proof'));
    await waitFor(() => expect(result.current.status.kind).not.toBe('working'));
    expect(result.current.status).toEqual({ kind: 'error', message, canRetry: false });
    expect(puts(wire)).toHaveLength(1);
  });
});

describe(scenario('Same person before writing') + ' push preferences', () => {
  for (const step of ['turn off', 'device lookup'] as const) {
    it.each(['changed', 'failed', 'ended'] as const)(step + ': blocks the write when identity is %s', async (reason) => {
      const { net, result, ready, device, events, wire } = setup({ enrolled: true });
      await ready();
      const next = reason === 'ended' ? signedOut : reason === 'failed' ? failure(500) : person('other');
      const count = calls(net, infoPath).length;
      if (step === 'device lookup') {
        const lookup = deferred<HttpReply>();
        net.endpoints.set(devices, lookup.promise);
        const before = calls(net, devices).length;
        act(() => result.current.turnOff());
        await waitFor(() => expect(calls(net, devices)).toHaveLength(before + 1));
        net.endpoints.set(infoPath, next);
        await act(async () => { lookup.resolve(known); });
      } else {
        net.endpoints.set(infoPath, next);
        act(() => result.current.turnOff());
      }
      if (reason === 'ended') {
        await waitFor(() => expect(events).toEqual(['sign-in']));
        expect(errorOf(result.current.status)).toBeFalsy();
      } else {
        await waitFor(() => expect(errorOf(result.current.status)).toBe(message));
        expect(events).toEqual([]);
      }
      expect(calls(net, infoPath).length).toBeGreaterThan(count);
      expect(net.requests.filter((r) => r.method.toUpperCase() === 'DELETE')).toEqual([]);
      expect(wire.map((r) => new URL(r.url).pathname)).toEqual([key]);
      expect(device.changes).toEqual([]);
    });
  }
});
