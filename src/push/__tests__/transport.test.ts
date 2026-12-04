import { APP_ID_HEADER_KEY, type Passflow } from '@passflow/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pushErrorId, pushRequest } from '../transport';

const host = { url: 'https://auth.example.test/', appId: 'app', getDeviceId: () => 'device' } as Passflow;

describe('REQ-2 push HTTP boundary', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends credentialed JSON and preserves status, error id and headers for the mapper', async () => {
    let request: Request | undefined;
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
      request = new Request(url, init);
      return Response.json({ error: { id: 'error.2fa.push.expired' } }, { status: 410, headers: { 'Retry-After': '10' } });
    });
    const answer = await pushRequest(host, 'POST', '/auth/push/approval/info', { challenge_id: 'c1' });
    expect(request?.url).toBe('https://auth.example.test/auth/push/approval/info');
    expect(request?.method).toBe('POST');
    expect(request?.credentials).toBe('include');
    expect(request?.headers.get(APP_ID_HEADER_KEY)).toBe('app');
    expect(request?.headers.get('X-Passflow-DeviceId')).toBe('device');
    expect(await request?.json()).toEqual({ challenge_id: 'c1' });
    expect(answer.status).toBe(410);
    expect(answer.headers?.get('Retry-After')).toBe('10');
    expect(pushErrorId(answer)).toBe('error.2fa.push.expired');
  });

  it('does not require JSON in an empty success response', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    const answer = await pushRequest(host, 'PUT', '/user/device/push', {});
    expect(answer).toMatchObject({ status: 204, body: {} });
    expect(pushErrorId(answer)).toBeUndefined();
  });

  it('does not reject when the connection fails', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    await expect(pushRequest(host, 'POST', '/auth/device/challenge', {})).resolves.toEqual({
      status: 0,
      body: {},
      headers: null,
    });
  });
});
