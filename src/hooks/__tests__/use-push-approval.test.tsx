import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '@/components/provider/__tests__/support/federated-harness';
import type { PushApprovalDecideResult, PushApprovalInfoResult } from '@/push/api-approval';
import { usePushApproval } from '../use-push-approval';

const harness = vi.hoisted(() => ({
  passflow: {},
  approvalInfo: vi.fn<(...args: unknown[]) => Promise<PushApprovalInfoResult>>(),
  approvalDecide: vi.fn<(...args: unknown[]) => Promise<PushApprovalDecideResult>>(),
}));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => harness.passflow }));
vi.mock('@/push/core-bridge', () => ({ getDeviceProofSigner: () => async () => 'proof' }));
vi.mock('@/push/api-approval', async (original) => ({
  ...(await original<typeof import('@/push/api-approval')>()),
  approvalInfo: harness.approvalInfo,
  approvalDecide: harness.approvalDecide,
}));

describe('usePushApproval', () => {
  beforeEach(() => {
    harness.approvalInfo.mockReset().mockResolvedValue({ kind: 'failed' });
  });
  afterEach(cleanup);

  it('reads the request once per mount under StrictMode', async () => {
    const { result } = renderHook(() => usePushApproval('c1'), { wrapper: StrictMode });
    await waitFor(() => expect(result.current.view).toEqual({ kind: 'failed', during: 'load' }));
    expect(harness.approvalInfo).toHaveBeenCalledTimes(1);
  });

  it('reads the request again on Try again', async () => {
    const { result } = renderHook(() => usePushApproval('c1'), { wrapper: StrictMode });
    await waitFor(() => expect(result.current.view.kind).toBe('failed'));
    harness.approvalInfo.mockResolvedValue({ kind: 'expired' });
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.view).toEqual({ kind: 'expired' }));
    expect(harness.approvalInfo).toHaveBeenCalledTimes(2);
    expect(harness.approvalInfo.mock.calls.map((call) => call[1])).toEqual(['c1', 'c1']);
  });

  it('reads the same request again after a time without one', async () => {
    harness.approvalInfo.mockResolvedValue({ kind: 'expired' });
    const { result, rerender } = renderHook(({ id }) => usePushApproval(id), { initialProps: { id: 'c1' as string | null } });
    await waitFor(() => expect(result.current.view.kind).toBe('expired'));
    rerender({ id: null });
    expect(result.current.view).toEqual({ kind: 'invalid' });

    rerender({ id: 'c1' });
    await waitFor(() => expect(result.current.view).toEqual({ kind: 'expired' }));
    expect(harness.approvalInfo).toHaveBeenCalledTimes(2);
  });

  it('drops a read that answers once there is no request', async () => {
    const gate = deferred<PushApprovalInfoResult>();
    harness.approvalInfo.mockReturnValue(gate.promise);
    const { result, rerender } = renderHook(({ id }) => usePushApproval(id), { initialProps: { id: 'c1' as string | null } });
    rerender({ id: null });
    await act(async () => gate.resolve({ kind: 'expired' }));

    expect(result.current.view).toEqual({ kind: 'invalid' });
  });

  describe('an answer that arrives late', () => {
    const infoOf = (id: string): PushApprovalInfoResult => ({
      kind: 'info',
      info: {
        state: 'pending',
        appName: `App of ${id}`,
        requestedAt: '2026-12-27T10:00:00Z',
        expiresAt: '2026-12-27T10:05:00Z',
        browser: 'Chrome',
        os: 'macOS',
        location: null,
        ip: '192.0.2.1',
        attemptsLeft: 3,
      },
    });
    const results: PushApprovalDecideResult[] = [
      { kind: 'answered', state: 'approved' },
      { kind: 'wrong-number', attemptsLeft: 2 },
      { kind: 'failed' },
    ];

    for (const change of ['another request', 'a reload'] as const) {
      it.each(results)(`leaves the view of ${change} as it is: $kind`, async (late) => {
        harness.approvalInfo.mockImplementation(async (_passflow, id) => infoOf(id as string));
        const gate = deferred<PushApprovalDecideResult>();
        harness.approvalDecide.mockReset().mockReturnValue(gate.promise);
        const { result, rerender } = renderHook(({ id }) => usePushApproval(id), { initialProps: { id: 'c1' } });
        await waitFor(() => expect(result.current.view.kind).toBe('form'));
        act(() => result.current.setNumber('123456'));
        act(() => result.current.approve());
        expect(harness.approvalDecide).toHaveBeenCalledTimes(1);

        if (change === 'a reload') act(() => result.current.reload());
        else rerender({ id: 'c2' });
        await waitFor(() => expect(result.current.view).toMatchObject({ kind: 'form', busy: false }));
        act(() => result.current.setNumber('654321'));
        const own = result.current.view;
        expect(own).toMatchObject({ info: { appName: change === 'a reload' ? 'App of c1' : 'App of c2' }, number: '654321' });
        await act(async () => gate.resolve(late));

        expect(result.current.view).toEqual(own);
      });
    }
  });
});
