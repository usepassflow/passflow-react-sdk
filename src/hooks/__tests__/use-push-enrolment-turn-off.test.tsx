import { PassflowError, type TwoFactorTrustedDevice } from '@passflow/core';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pushEnrolmentErrors } from '@/push/messages/enrolment';
import { usePushEnrolment } from '../use-push-enrolment';

const harness = vi.hoisted(() => ({
  pf: {
    url: 'https://auth.example.test',
    appId: 'app',
    getDeviceId: () => 'this-device',
    getAppSettings: async () => ({ push: { webpush_vapid_public_key: 'AQID' } }),
    getTokensWithRefresh: async () => ({ access_token: 'signed-in' }),
    devicePushProof: async (use: string, jti: string) => `${use}:${jti}`,
    getTrustedDevices: vi.fn(),
    removeTrustedDevicePush: vi.fn(),
  },
}));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => harness.pf }));
vi.mock('@/hooks/use-upgrade', () => ({ useUpgrade: () => ({ elevate: vi.fn() }) }));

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
  let unsubscribe: ReturnType<typeof vi.fn>;
  let putStatus: number;

  const stubBrowser = (subscribed: boolean) => {
    unsubscribe = vi.fn(async () => true);
    const existing = { ...subscription, toJSON: () => subscription, unsubscribe };
    const registration = {
      pushManager: {
        getSubscription: async () => (subscribed ? existing : null),
        subscribe: async () => existing,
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
    putStatus = 204;
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.url.endsWith('/auth/device/challenge')) return Response.json({ challenge: 'dc' });
      if (putStatus === 204) return new Response(null, { status: 204 });
      return Response.json(
        { error: { id: 'error.2fa.push.device_limit', message: 'limit', status: putStatus } },
        { status: putStatus },
      );
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const enrolledHook = async () => {
    stubBrowser(true);
    const hook = renderHook(() => usePushEnrolment(worker));
    await waitFor(() => expect(hook.result.current.status.kind).toBe('enrolled'));
    return hook;
  };

  it('turns this browser off on the server and unsubscribes it', async () => {
    harness.pf.getTrustedDevices.mockResolvedValue([
      device('other', { push_approval: pushOn }),
      device('here', { current: true, push_approval: pushOn }),
    ]);
    harness.pf.removeTrustedDevicePush.mockResolvedValue(undefined);
    const { result } = await enrolledHook();

    act(() => result.current.turnOff());
    await waitFor(() => expect(result.current.status).toEqual({ kind: 'idle' }));
    expect(harness.pf.removeTrustedDevicePush.mock.calls).toEqual([['here']]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('only unsubscribes when the server has no approvals for this browser', async () => {
    harness.pf.getTrustedDevices.mockResolvedValue([device('here', { current: true })]);
    const { result } = await enrolledHook();

    act(() => result.current.turnOff());
    await waitFor(() => expect(result.current.status).toEqual({ kind: 'idle' }));
    expect(harness.pf.removeTrustedDevicePush).not.toHaveBeenCalled();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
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
    ['the list cannot be read', () => harness.pf.getTrustedDevices.mockRejectedValue(failure(503))],
  ])('stays on and says so when %s', async (_name, arrange) => {
    harness.pf.getTrustedDevices.mockResolvedValue([device('here', { current: true, push_approval: pushOn })]);
    arrange();
    const { result } = await enrolledHook();

    act(() => result.current.turnOff());
    await waitFor(() => expect(result.current.status).toEqual({ kind: 'enrolled', error: pushEnrolmentErrors.turnOffFailed }));
    expect(unsubscribe).not.toHaveBeenCalled();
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
