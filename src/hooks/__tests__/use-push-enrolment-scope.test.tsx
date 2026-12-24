import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePushEnrolment } from '../use-push-enrolment';

const harness = vi.hoisted(() => ({
  pf: {
    url: 'https://auth.example.test',
    appId: 'app',
    getDeviceId: () => 'scope-device',
    getAppSettings: async () => ({ push: { webpush_vapid_public_key: 'AQID' } }),
    getDeliveryMode: () => 'json_body',
    getTokensWithRefresh: async () => ({ access_token: 'signed-in' }),
    devicePushProof: async (use: string, jti: string) => `${use}:${jti}`,
  },
}));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => harness.pf }));
vi.mock('@/hooks/use-upgrade', () => ({ useUpgrade: () => ({ elevate: vi.fn() }) }));

const worker = '/passflow-push-sw.js?approval=/web/push-approval';
const subscription = { endpoint: 'https://push.example.test/me', keys: { auth: 'auth', p256dh: 'key' } };

describe('usePushEnrolment service worker scope', () => {
  let register: ReturnType<typeof vi.fn>;
  let getRegistration: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
    vi.stubGlobal('PushManager', class {});
    const registration = {
      pushManager: {
        getSubscription: async () => null,
        subscribe: async () => ({ ...subscription, toJSON: () => subscription }),
      },
    };
    register = vi.fn(async () => registration);
    getRegistration = vi.fn(async () => undefined);
    const navigator = Object.create(globalThis.navigator);
    Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration, register } });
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

  it.each([
    ['without a scope', undefined, worker, [worker, undefined]],
    ['with its own scope', '/passflow-push/', '/passflow-push/', [worker, { scope: '/passflow-push/' }]],
  ] as const)('%s: reads and registers the matching worker', async (_name, scope, lookup, registered) => {
    const { result } = renderHook(() => usePushEnrolment(worker, scope));
    await waitFor(() => expect(result.current.status.kind).toBe('idle'));
    expect(getRegistration).toHaveBeenCalledWith(lookup);
    act(() => result.current.turnOn());
    await waitFor(() => expect(result.current.status.kind).toBe('enrolled'));
    expect(register.mock.calls).toEqual([registered]);
  });
});
