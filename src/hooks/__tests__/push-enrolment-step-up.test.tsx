import { PassflowError } from '@passflow/core';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PushEnrolment } from '@/components/form/push-enrolment';
import type { PushEnrolmentViewState } from '@/components/ui/push-enrolment';

// Exercise the controller through its public view contract; no DOM, dialog or styles under test.
const harness = vi.hoisted(() => ({
  state: undefined as PushEnrolmentViewState | undefined,
  elevate: vi.fn(),
  mode: 'json_body',
  refreshToken: vi.fn(),
  steps: [] as string[],
  pf: {
    url: 'https://auth.example.test',
    appId: 'app',
    getDeviceId: () => 'step-up-device',
    getAppSettings: async () => ({ push: { webpush_vapid_public_key: 'AQID' } }),
    getDeliveryMode: () => harness.mode,
    isAuthenticated: () => true,
    refreshToken: () => harness.refreshToken(),
    getTokensWithRefresh: async () => (harness.mode === 'cookie' ? { id_token: 'id' } : { access_token: 'signed-in' }),
    devicePushProof: async (use: string, jti: string) => {
      harness.steps.push('sign');
      return `${use}:${jti}`;
    },
  },
}));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => harness.pf }));
vi.mock('@/hooks/use-app-settings', () => ({ useAppSettings: () => ({ appSettings: {} }) }));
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
describe('registration across a step-up prompt', () => {
  beforeEach(() => {
    harness.state = undefined;
    harness.elevate.mockReset();
    harness.mode = 'json_body';
    harness.refreshToken.mockReset();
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
      expect(harness.refreshToken).not.toHaveBeenCalled();
    },
  );

  describe('in a cookie app', () => {
    const { steps } = harness;
    const attempt = ['POST /auth/device/challenge', 'sign', 'PUT /user/device/push'];
    const expired = () => new Response(null, { status: 401 });
    const enrolled = () => new Response(null, { status: 204 });
    const originRefused = () => Response.json({ error: { id: 'error.api.origin.not.allowed', status: 403 } }, { status: 403 });
    let puts: (() => Response)[] = [];
    let proofs: string[] = [];
    beforeEach(() => {
      steps.length = 0;
      proofs = [];
      harness.mode = 'cookie';
      harness.refreshToken.mockImplementation(async () => void steps.push('refresh'));
      harness.elevate.mockImplementation(async () => {
        steps.push('step-up');
        return { status: 'success' };
      });
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        steps.push(`${req.method} ${new URL(req.url).pathname}`);
        if (req.method === 'POST') return Response.json({ challenge: `dc-${proofs.length + 1}` });
        proofs.push((await req.json()).proof);
        return (puts.shift() ?? enrolled)();
      });
    });
    const turnOn = async () => {
      render(<PushEnrolment serviceWorkerUrl={worker} />);
      await waitFor(() => expect(harness.state?.kind).toBe('idle'));
      act(() => {
        if (harness.state?.kind === 'idle') harness.state.onTurnOn();
      });
    };

    it.each([
      ['a session that works is not refreshed', [], attempt, 'enrolled'],
      ['a step-up needs no refresh', [challenge], [...attempt, 'step-up', ...attempt], 'enrolled'],
      ['a 401 refreshes once and enrols again', [expired], [...attempt, 'refresh', ...attempt], 'enrolled'],
      ['a second 401 is the general failure', [expired, expired], [...attempt, 'refresh', ...attempt], 'error'],
      [
        'a step-up after the refresh still opens',
        [expired, challenge],
        [...attempt, 'refresh', ...attempt, 'step-up', ...attempt],
        'enrolled',
      ],
      ['a 401 after a step-up is the general failure', [challenge, expired], [...attempt, 'step-up', ...attempt], 'error'],
    ])('%s', async (_name, answers, expected, kind) => {
      puts = [...answers];
      await turnOn();
      await waitFor(() => expect(harness.state?.kind).toBe(kind));
      expect(steps).toEqual(expected);
      expect(proofs).toEqual(proofs.map((_, index) => `push_enrol:dc-${index + 1}`));
      if (kind === 'error') {
        expect(harness.state).toMatchObject({
          message: "We couldn't turn on sign-in approvals.",
          onRetry: expect.any(Function),
        });
      }
    });

    it('asks for no challenge and signs nothing before the refresh ends', async () => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      puts = [expired];
      harness.refreshToken.mockImplementation(() => {
        steps.push('refresh');
        return held;
      });
      await turnOn();
      await waitFor(() => expect(steps).toContain('refresh'));
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
      expect(steps).toEqual([...attempt, 'refresh']);

      release();
      await waitFor(() => expect(harness.state?.kind).toBe('enrolled'));
      expect(steps).toEqual([...attempt, 'refresh', ...attempt]);
    });

    it.each(['cookie', 'json_body'])('shows the setup text when the PUT refuses the origin (%s)', async (mode) => {
      harness.mode = mode;
      puts = [originRefused];
      await turnOn();
      await waitFor(() => expect(harness.state?.kind).toBe('error'));
      expect(harness.state).toEqual({
        kind: 'error',
        message: 'This service is not set up correctly. Contact its administrator.',
        onRetry: undefined,
      });
      expect(steps).toEqual(attempt);
    });

    it.each([
      ['error.api.origin.not.allowed', 403, 'This service is not set up correctly. Contact its administrator.', false],
      ['error.server', 500, "We couldn't turn on sign-in approvals.", true],
    ])('sends nothing more when the refresh is refused with %s', async (id, status, message, canRetry) => {
      puts = [expired];
      harness.refreshToken.mockImplementation(async () => {
        steps.push('refresh');
        throw new PassflowError({ id, status, message: 'Operator detail', location: '', time: '' });
      });
      await turnOn();
      await waitFor(() => expect(harness.state?.kind).toBe('error'));
      expect(harness.state).toEqual({ kind: 'error', message, onRetry: canRetry ? expect.any(Function) : undefined });
      expect(steps).toEqual([...attempt, 'refresh']);
    });
  });
});
