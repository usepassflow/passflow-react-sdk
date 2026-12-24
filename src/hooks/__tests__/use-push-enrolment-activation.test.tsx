import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pushEnrolmentErrors } from '@/push/messages/enrolment';
import { usePushEnrolment } from '../use-push-enrolment';

const harness = vi.hoisted(() => ({
  pf: {
    url: 'https://auth.example.test',
    appId: 'app',
    getDeviceId: () => 'activation-device',
    getAppSettings: async () => ({ push: { webpush_vapid_public_key: 'AQID' } }),
    getDeliveryMode: () => 'json_body',
    getTokensWithRefresh: async () => ({ access_token: 'signed-in' }),
    devicePushProof: async (use: string, jti: string) => `${use}:${jti}`,
  },
}));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => harness.pf }));
vi.mock('@/hooks/use-upgrade', () => ({ useUpgrade: () => ({ elevate: vi.fn() }) }));

const workerUrl = '/passflow-push-sw.js?approval=/web/push-approval';
const subscription = { endpoint: 'https://push.example.test/me', keys: { auth: 'auth', p256dh: 'key' } };

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = 'installing';
}

type FakeRegistration = {
  active: FakeWorker | null;
  installing: FakeWorker | null;
  waiting: FakeWorker | null;
  pushManager: { getSubscription: () => Promise<null>; subscribe: ReturnType<typeof vi.fn> };
};

describe('usePushEnrolment on a first-time service worker', () => {
  let worker: FakeWorker;
  let registration: FakeRegistration;
  let register: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
    vi.stubGlobal('PushManager', class {});
    worker = new FakeWorker();
    registration = {
      active: null,
      installing: worker,
      waiting: null,
      pushManager: {
        getSubscription: async () => null,
        // The Push API rejects a subscribe on a registration that has no active worker yet.
        subscribe: vi.fn(async () => {
          if (!registration.active) {
            throw new DOMException('Subscription failed - no active Service Worker', 'AbortError');
          }
          return { ...subscription, toJSON: () => subscription };
        }),
      },
    };
    register = vi.fn(async () => registration);
    const navigator = Object.create(globalThis.navigator);
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistration: async () => undefined, register },
    });
    vi.stubGlobal('navigator', navigator);
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.url.endsWith('/auth/device/challenge')) return Response.json({ challenge: 'dc' });
      return new Response(null, { status: 204 });
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const settleWorker = async (state: 'activated' | 'redundant') => {
    await waitFor(() => expect(register).toHaveBeenCalled());
    // Let the registration promise resolve and its continuation run before the worker changes state.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    if (state === 'activated') {
      for (const step of ['installed', 'activating'] as const) {
        act(() => {
          worker.state = step;
          worker.dispatchEvent(new Event('statechange'));
        });
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
        expect(registration.pushManager.subscribe).not.toHaveBeenCalled();
      }
    }
    act(() => {
      registration.installing = null;
      if (state === 'activated') registration.active = worker;
      worker.state = state;
      worker.dispatchEvent(new Event('statechange'));
    });
  };

  it('subscribes once a first-time worker has activated', async () => {
    const { result } = renderHook(() => usePushEnrolment(workerUrl));
    await waitFor(() => expect(result.current.status.kind).toBe('idle'));
    act(() => result.current.turnOn());
    await settleWorker('activated');
    await waitFor(() => expect(result.current.status).toEqual({ kind: 'enrolled' }));
    expect(registration.pushManager.subscribe).toHaveBeenCalledTimes(1);
  });

  it('shows the subscribe error when the new worker fails to install', async () => {
    const { result } = renderHook(() => usePushEnrolment(workerUrl));
    await waitFor(() => expect(result.current.status.kind).toBe('idle'));
    act(() => result.current.turnOn());
    await settleWorker('redundant');
    await waitFor(() =>
      expect(result.current.status).toEqual({
        kind: 'error',
        message: pushEnrolmentErrors.subscribeFailed,
        canRetry: true,
      }),
    );
  });
});
