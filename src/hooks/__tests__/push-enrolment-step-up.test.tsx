import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PushEnrolment } from '@/components/form/push-enrolment';
import type { PushEnrolmentViewState } from '@/components/ui/push-enrolment';

// Exercise the controller through its public view contract; no DOM, dialog or styles under test.
const harness = vi.hoisted(() => ({
  state: undefined as PushEnrolmentViewState | undefined,
  elevate: vi.fn(),
  pf: {
    url: 'https://auth.example.test',
    appId: 'app',
    getDeviceId: () => 'step-up-device',
    getAppSettings: async () => ({ push: { webpush_vapid_public_key: 'AQID' } }),
    getTokensWithRefresh: async () => ({ access_token: 'signed-in' }),
    devicePushProof: async (use: string, jti: string) => `${use}:${jti}`,
  },
}));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => harness.pf }));
vi.mock('@/hooks/use-upgrade', () => ({ useUpgrade: () => ({ elevate: harness.elevate }) }));
vi.mock('@/components/ui/push-enrolment', async (original) => ({
  ...(await original<typeof import('@/components/ui/push-enrolment')>()),
  PushEnrolmentView: ({ state }: { state: PushEnrolmentViewState }) => {
    harness.state = state;
    return null;
  },
}));

const worker = '/approval-sw.js';
const subscription = { endpoint: 'https://push.example.test/me', keys: { auth: 'auth', p256dh: 'key' } };
const challenge = () =>
  Response.json(
    { error: { id: 'error.2fa.push.step_up_required', status: 403 } },
    {
      status: 403,
      headers: { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2", max_age=600' },
    },
  );
describe('REQ-6 registration across a step-up prompt', () => {
  beforeEach(() => {
    harness.state = undefined;
    harness.elevate.mockReset();
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
    vi.stubGlobal('PushManager', class {});
    const registration = {
      pushManager: {
        getSubscription: async () => null,
        subscribe: async () => ({
          ...subscription,
          toJSON: () => subscription,
        }),
      },
    };
    const navigator = Object.create(globalThis.navigator);
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: async () => undefined,
        register: async () => registration,
        ready: Promise.resolve(registration),
      },
    });
    vi.stubGlobal('navigator', navigator);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each(['success', 'second refusal', 'cancel'] as const)(
    '%s: retries only after confirmation, with a fresh proof',
    async (outcome) => {
      let resolve!: (value: { status: 'success' } | null) => void;
      const confirmation = new Promise<{ status: 'success' } | null>((done) => {
        resolve = done;
      });
      harness.elevate.mockReturnValue(confirmation);
      const proofs: string[] = [];
      let issued = 0;
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        if (req.url === harness.pf.url + '/auth/device/challenge' && req.method === 'POST') {
          return Response.json({ challenge: `dc-${++issued}` });
        }
        if (req.url !== harness.pf.url + '/user/device/push' || req.method !== 'PUT') throw Error('Unexpected request');
        proofs.push((await req.json()).proof);
        return proofs.length === 1 || outcome === 'second refusal' ? challenge() : new Response(null, { status: 204 });
      });
      render(<PushEnrolment serviceWorkerUrl={worker} />);
      await waitFor(() => expect(harness.state?.kind).toBe('idle'));
      act(() => {
        if (harness.state?.kind === 'idle') harness.state.onTurnOn();
      });
      await waitFor(() => expect(harness.elevate).toHaveBeenCalledWith({ acrValues: '2', maxAge: 600 }));
      expect(proofs).toEqual(['push_enrol:dc-1']);
      await act(async () => {
        resolve(outcome === 'cancel' ? null : { status: 'success' });
      });
      await waitFor(() => expect(harness.state?.kind).toBe(outcome === 'success' ? 'enrolled' : 'step-up'));
      expect(harness.elevate).toHaveBeenCalledTimes(1);
      expect(proofs).toEqual(outcome === 'cancel' ? ['push_enrol:dc-1'] : ['push_enrol:dc-1', 'push_enrol:dc-2']);
      expect(issued).toBe(proofs.length);
    },
  );
});
