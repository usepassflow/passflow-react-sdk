import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PushApprovalInfoResult } from '@/push/api-approval';
import { usePushApproval } from '../use-push-approval';

const harness = vi.hoisted(() => ({
  passflow: {},
  approvalInfo: vi.fn<(...args: unknown[]) => Promise<PushApprovalInfoResult>>(),
}));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => harness.passflow }));
vi.mock('@/push/core-bridge', () => ({ getDeviceProofSigner: () => async () => 'proof' }));
vi.mock('@/push/api-approval', async (original) => ({
  ...(await original<typeof import('@/push/api-approval')>()),
  approvalInfo: harness.approvalInfo,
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
});
