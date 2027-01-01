import { PassflowError, type TwoFactorTrustedDevice, UpgradeCancelledError, UpgradeSessionChangedError } from '@passflow/core';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pushEnrolmentErrors } from '@/push/messages/enrolment';
import { usePushEnrolment } from '../use-push-enrolment';

const harness = vi.hoisted(() => ({
  elevate: vi.fn(async () => ({ status: 'cancelled' })),
  pf: {
    url: 'https://auth.example.test',
    appId: 'app',
    getDeviceId: () => 'this-device',
    getAppSettings: async () => ({ push: { webpush_vapid_public_key: 'AQID' } }),
    getDeliveryMode: () => 'json_body',
    getTokensWithRefresh: async () => ({ access_token: 'signed-in' }),
    devicePushProof: async (use: string, jti: string) => `${use}:${jti}`,
    getTrustedDevices: vi.fn(),
    removeTrustedDevicePush: vi.fn(),
  },
}));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => harness.pf }));
vi.mock('@/hooks/use-upgrade', () => ({ useUpgrade: () => ({ elevate: harness.elevate }) }));

const worker = '/passflow-push-sw.js?approval=/web/push-approval';
const subscription = { endpoint: 'https://push.example.test/me', keys: { auth: 'auth', p256dh: 'key' } };
const pushOn = { registered_at: '2026-12-01T00:00:00Z' };

const device = (id: string, extra: Partial<TwoFactorTrustedDevice> = {}): TwoFactorTrustedDevice => ({
  id,
  user_agent: 'Mozilla/5.0',
  created_at: '2026-10-01T00:00:00Z',
  expires_at: '2027-01-01T00:00:00Z',
  trusted: true,
  current: false,
  ...extra,
});

const failure = (status: number) =>
  new PassflowError({ id: 'error.any', message: 'private diagnostic', status, location: '', time: '' });

describe('usePushEnrolment turning approvals off', () => {
  const here = device('here', { current: true, push_approval: pushOn });
  const changes: string[] = [];
  let unsubscribe: ReturnType<typeof vi.fn>;
  let subscribe: ReturnType<typeof vi.fn>;
  let putStatus: number;
  let putError: string;

  /** `madeWith`: the app key of the browser's subscription, when the browser tells it. */
  const stubBrowser = (subscribed: boolean, madeWith?: number[]) => {
    let active = subscribed;
    unsubscribe = vi.fn(async () => {
      changes.push('unsubscribe');
      active = false;
      return true;
    });
    const existing = {
      ...subscription,
      options: madeWith && { applicationServerKey: new Uint8Array(madeWith).buffer },
      toJSON: () => subscription,
      unsubscribe,
    };
    const registration = {
      pushManager: {
        getSubscription: async () => (active ? existing : null),
        subscribe,
      },
    };
    const navigator = Object.create(globalThis.navigator);
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistration: async () => registration, register: async () => registration },
    });
    vi.stubGlobal('navigator', navigator);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    harness.pf.getTrustedDevices.mockResolvedValue([here]);
    changes.length = 0;
    putStatus = 204;
    putError = 'error.2fa.push.device_limit';
    subscribe = vi.fn(async () => {
      changes.push('subscribe');
      return { ...subscription, toJSON: () => subscription, unsubscribe };
    });
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.url.endsWith('/auth/device/challenge')) return Response.json({ challenge: 'dc' });
      changes.push('put');
      if (putStatus === 204) return new Response(null, { status: 204 });
      return Response.json({ error: { id: putError, message: 'refused', status: putStatus } }, { status: putStatus });
    });
  });
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(harness.pf, 'hostedSession');
    vi.unstubAllGlobals();
  });

  const openedHook = async () => {
    const hook = renderHook(() => usePushEnrolment(worker));
    await waitFor(() => expect(hook.result.current.status.kind).not.toBe('checking'));
    return hook;
  };
  const enrolledHook = async () => {
    stubBrowser(true);
    const hook = await openedHook();
    expect(hook.result.current.status.kind).toBe('enrolled');
    return hook;
  };

  it.each([
    ['this browser has no approvals of this person', [device('here', { current: true })]],
    ['the server does not know this browser', [device('other', { push_approval: pushOn })]],
    ['the list is empty', []],
  ])('shows Turn on over a subscription when %s', async (_name, devices) => {
    harness.pf.getTrustedDevices.mockResolvedValue(devices);
    stubBrowser(true, [1, 2, 3]);
    const { result } = await openedHook();
    expect(result.current.status).toEqual({ kind: 'idle' });
    expect(changes).toEqual([]);
  });

  it.each([
    ['this app', [1, 2, 3]],
    ['another app', [9, 9, 9]],
  ])('stays on when the list cannot be read, with a subscription of %s', async (_name, madeWith) => {
    harness.pf.getTrustedDevices.mockRejectedValue(failure(503));
    stubBrowser(true, madeWith);
    const { result } = await openedHook();
    expect(result.current.status).toEqual({ kind: 'enrolled' });
  });

  it('turning off removes the approvals of this person and keeps the browser subscription', async () => {
    harness.pf.getTrustedDevices.mockResolvedValue([
      device('other', { push_approval: pushOn }),
      device('here', { current: true, push_approval: pushOn }),
    ]);
    harness.pf.removeTrustedDevicePush.mockResolvedValue(undefined);
    const { result } = await enrolledHook();

    act(() => result.current.turnOff());
    await waitFor(() => expect(result.current.status).toEqual({ kind: 'idle' }));
    expect(harness.pf.removeTrustedDevicePush.mock.calls).toEqual([['here']]);
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it('turning off sends and cancels nothing when the approvals are of another person', async () => {
    harness.pf.getTrustedDevices.mockRejectedValueOnce(failure(503)).mockResolvedValue([device('here', { current: true })]);
    const { result } = await enrolledHook();

    act(() => result.current.turnOff());
    await waitFor(() => expect(result.current.status).toEqual({ kind: 'idle' }));
    expect(harness.pf.removeTrustedDevicePush).not.toHaveBeenCalled();
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it('counts a device the server no longer knows as turned off', async () => {
    harness.pf.getTrustedDevices.mockResolvedValue([device('here', { current: true, push_approval: pushOn })]);
    harness.pf.removeTrustedDevicePush.mockRejectedValue(failure(404));
    const { result } = await enrolledHook();

    act(() => result.current.turnOff());
    await waitFor(() => expect(result.current.status).toEqual({ kind: 'idle' }));
  });

  it.each([
    ['the server refuses', () => harness.pf.removeTrustedDevicePush.mockRejectedValue(failure(500))],
    [
      'the list cannot be read',
      () => harness.pf.getTrustedDevices.mockResolvedValueOnce([here]).mockRejectedValue(failure(503)),
    ],
  ])('stays on and says so when %s', async (_name, arrange) => {
    arrange();
    const { result } = await enrolledHook();

    act(() => result.current.turnOff());
    await waitFor(() => expect(result.current.status).toEqual({ kind: 'enrolled', error: pushEnrolmentErrors.turnOffFailed }));
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it.each([
    ['the write', () => harness.pf.removeTrustedDevicePush.mockRejectedValue(new UpgradeCancelledError())],
    [
      'the list',
      () => harness.pf.getTrustedDevices.mockResolvedValueOnce([here]).mockRejectedValue(new UpgradeCancelledError()),
    ],
  ])('stays on without an error when a step-up ended before %s', async (_name, arrange) => {
    arrange();
    const { result } = await enrolledHook();

    act(() => result.current.turnOff());
    await waitFor(() => expect(result.current.status).toEqual({ kind: 'enrolled' }));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current.status).toEqual({ kind: 'enrolled' });
  });

  // No dialog opens there for a session that changed.
  it('says so on the hosted login page when the session changed during the step-up', async () => {
    const state = { status: 'signed-in', session: { sub: 'ann' } };
    const answer = { push: { webpush_vapid_public_key: 'AQID' }, devices: [here] };
    Object.assign(harness.pf, {
      hostedSession: { state, refresh: async () => state, fetch: async () => Response.json(answer) },
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
    });
    harness.pf.removeTrustedDevicePush.mockRejectedValue(new UpgradeSessionChangedError());
    const { result } = await enrolledHook();

    act(() => result.current.turnOff());
    await waitFor(() => expect(result.current.status).toEqual({ kind: 'enrolled', error: pushEnrolmentErrors.turnOffFailed }));
  });

  describe('with a subscription made through another app', () => {
    const notOn = [device('here', { current: true })];
    const conflict = () => Promise.reject(Object.assign(new Error('Another key'), { name: 'InvalidStateError' }));
    const warned = { kind: 'idle', replacesOtherApp: true };

    const warnedHook = async () => {
      harness.pf.getTrustedDevices.mockResolvedValue(notOn);
      stubBrowser(true, [9, 9, 9]);
      const hook = await openedHook();
      expect(hook.result.current.status).toEqual(warned);
      return hook;
    };

    it('is on when the list says so', async () => {
      stubBrowser(true, [9, 9, 9]);
      const { result } = await openedHook();
      expect(result.current.status).toEqual({ kind: 'enrolled' });
      expect(changes).toEqual([]);
    });

    it('is off and says that turning on replaces it when this person has no approvals here', async () => {
      await warnedHook();
      expect(harness.pf.getTrustedDevices).toHaveBeenCalledTimes(1);
      expect(changes).toEqual([]);
    });

    it('Turn on replaces the subscription, then registers', async () => {
      const { result } = await warnedHook();
      act(() => result.current.turnOn());
      await waitFor(() => expect(result.current.status).toEqual({ kind: 'enrolled' }));
      expect(changes).toEqual(['unsubscribe', 'subscribe', 'put']);
    });

    it("Turn on keeps a subscription that became this app's own since the text was shown", async () => {
      const { result } = await warnedHook();
      stubBrowser(true, [1, 2, 3]);
      act(() => result.current.turnOn());
      await waitFor(() => expect(result.current.status).toEqual({ kind: 'enrolled' }));
      expect(changes).toEqual(['subscribe', 'put']);
    });

    it('Set up again tells first and replaces on the second click', async () => {
      stubBrowser(true, [9, 9, 9]);
      subscribe.mockImplementationOnce(conflict);
      const { result } = await openedHook();
      act(() => result.current.turnOn());
      await waitFor(() => expect(result.current.status).toEqual(warned));
      expect(changes).toEqual([]);

      act(() => result.current.turnOn());
      await waitFor(() => expect(result.current.status).toEqual({ kind: 'enrolled' }));
      expect(changes).toEqual(['unsubscribe', 'subscribe', 'put']);
    });

    it('Turn on tells first and replaces on the second click when the browser does not tell the key', async () => {
      harness.pf.getTrustedDevices.mockResolvedValue(notOn);
      stubBrowser(true);
      subscribe.mockImplementationOnce(conflict);
      const { result } = await openedHook();
      expect(result.current.status).toEqual({ kind: 'idle' });
      act(() => result.current.turnOn());
      await waitFor(() => expect(result.current.status).toEqual(warned));
      expect(changes).toEqual([]);

      act(() => result.current.turnOn());
      await waitFor(() => expect(result.current.status).toEqual({ kind: 'enrolled' }));
      expect(changes).toEqual(['unsubscribe', 'subscribe', 'put']);
    });

    it('removes the new subscription when the server refuses it', async () => {
      putStatus = 409;
      const { result } = await warnedHook();
      act(() => result.current.turnOn());
      await waitFor(() => expect(result.current.status.kind).toBe('device-limit'));
      expect(changes).toEqual(['unsubscribe', 'subscribe', 'put', 'unsubscribe']);
    });

    it("removes the new subscription when the step-up is cancelled, and Confirm it's you subscribes afresh", async () => {
      putStatus = 403;
      putError = 'error.2fa.push.step_up_required';
      const { result } = await warnedHook();
      act(() => result.current.turnOn());
      await waitFor(() => expect(result.current.status).toEqual({ kind: 'step-up' }));
      expect(changes).toEqual(['unsubscribe', 'subscribe', 'put', 'unsubscribe']);

      changes.length = 0;
      putStatus = 204;
      act(() => result.current.turnOn());
      await waitFor(() => expect(result.current.status).toEqual({ kind: 'enrolled' }));
      expect(changes).toEqual(['subscribe', 'put']);
    });

    it('removes the subscription of every run until one ends enrolled', async () => {
      putStatus = 403;
      putError = 'error.2fa.push.step_up_required';
      const { result } = await warnedHook();
      const runs = async (kind: string, expected: string[]) => {
        changes.length = 0;
        act(() => result.current.turnOn());
        await waitFor(() => expect(result.current.status.kind).toBe('working'));
        await waitFor(() => expect(result.current.status.kind).toBe(kind));
        expect(changes).toEqual(expected);
      };
      await runs('step-up', ['unsubscribe', 'subscribe', 'put', 'unsubscribe']);
      await runs('step-up', ['subscribe', 'put', 'unsubscribe']);
      putStatus = 204;
      await runs('enrolled', ['subscribe', 'put']);
      // Registered by now, so a later refusal keeps it.
      putStatus = 403;
      await runs('step-up', ['subscribe', 'put']);
    });
  });

  describe('at the device limit', () => {
    const atLimit = async () => {
      putStatus = 409;
      stubBrowser(false);
      const hook = renderHook(() => usePushEnrolment(worker));
      await waitFor(() => expect(hook.result.current.status.kind).toBe('idle'));
      act(() => hook.result.current.turnOn());
      await waitFor(() => expect(hook.result.current.status.kind).toBe('device-limit'));
      return hook;
    };

    it('lists only the browsers with approvals on', async () => {
      harness.pf.getTrustedDevices.mockResolvedValue([
        device('a', { push_approval: pushOn }),
        device('b'),
        device('c', { push_approval: pushOn }),
      ]);
      const { result } = await atLimit();
      const { status } = result.current;
      expect(status.kind === 'device-limit' && status.browsers.map((d) => d.id)).toEqual(['a', 'c']);
      expect(unsubscribe).not.toHaveBeenCalled();
    });

    it('shows an empty list when the browsers cannot be read', async () => {
      harness.pf.getTrustedDevices.mockRejectedValue(failure(500));
      const { result } = await atLimit();
      expect(result.current.status).toEqual({ kind: 'device-limit', browsers: [] });
    });

    it('turns one listed browser off, then lets this one turn on', async () => {
      harness.pf.getTrustedDevices.mockResolvedValue([device('a', { push_approval: pushOn })]);
      harness.pf.removeTrustedDevicePush.mockResolvedValue(undefined);
      const { result } = await atLimit();

      act(() => result.current.turnOff('a'));
      await waitFor(() => expect(result.current.status).toEqual({ kind: 'idle' }));
      expect(harness.pf.removeTrustedDevicePush.mock.calls).toEqual([['a']]);
    });

    it('keeps the list and says so when turning one off fails', async () => {
      const listed = device('a', { push_approval: pushOn });
      harness.pf.getTrustedDevices.mockResolvedValue([listed]);
      harness.pf.removeTrustedDevicePush.mockRejectedValue(failure(500));
      const { result } = await atLimit();

      act(() => result.current.turnOff('a'));
      await waitFor(() =>
        expect(result.current.status).toEqual({
          kind: 'device-limit',
          browsers: [listed],
          error: pushEnrolmentErrors.turnOffFailed,
        }),
      );
    });
  });
});
