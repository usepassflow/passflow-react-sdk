import type { TwoFactorChallengeResponse } from '@passflow/core';
import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePushWait } from '../use-push-wait';

const core = vi.hoisted(() => ({
  pushStatus: vi.fn<(challengeId: string) => Promise<{ status: string; expires_in_seconds?: number }>>(),
  verifyV2: vi.fn<(body: { challenge_id: string; method: string }) => Promise<unknown>>(),
}));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => passflow }));
const passflow = { twoFactor: core };

const challenge = (challenge_id: string, expires_in_seconds = 120, number_match = '482190') =>
  ({ challenge_id, number_match, expires_in_seconds, method: 'push_webpush' }) as unknown as TwoFactorChallengeResponse;

/** Moves fake time on and lets the answers it started settle. */
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const polledIds = () => core.pushStatus.mock.calls.map(([id]) => id);

/** Renders the hook with one challenge object kept across renders. */
const wait = (current: TwoFactorChallengeResponse, onSignedIn = vi.fn(), strict = false) =>
  renderHook((props: { current: TwoFactorChallengeResponse }) => usePushWait(props.current, onSignedIn), {
    initialProps: { current },
    wrapper: strict ? StrictMode : undefined,
  });

describe('usePushWait', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    core.pushStatus.mockReset().mockResolvedValue({ status: 'pending' });
    core.verifyV2.mockReset().mockResolvedValue({ access_token: 'access' });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('stops polling once the request is approved and verifies exactly once', async () => {
    core.pushStatus.mockResolvedValue({ status: 'approved' });
    let finish!: (tokens: unknown) => void;
    core.verifyV2.mockReturnValue(
      new Promise((done) => {
        finish = done;
      }),
    );
    const onSignedIn = vi.fn();
    const { result } = wait(challenge('c1'), onSignedIn, true);
    await advance(2000);
    expect(result.current.state.kind).toBe('verifying');
    await advance(20000);
    expect(core.pushStatus).toHaveBeenCalledTimes(1);
    expect(core.verifyV2).toHaveBeenCalledTimes(1);
    await act(async () => finish({ access_token: 'access' }));
    await advance(20000);
    expect(core.pushStatus).toHaveBeenCalledTimes(1);
    expect(core.verifyV2).toHaveBeenCalledTimes(1);
    expect(core.verifyV2).toHaveBeenCalledWith({ challenge_id: 'c1', method: 'push_webpush' });
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  it('stops polling at the deadline and shows the request expired', async () => {
    const { result } = wait(challenge('c1', 3));
    await advance(3000);
    expect(result.current.state).toEqual({ kind: 'expired' });
    const polls = core.pushStatus.mock.calls.length;
    await advance(20000);
    expect(core.pushStatus).toHaveBeenCalledTimes(polls);
    expect(core.verifyV2).not.toHaveBeenCalled();
  });

  it('stops polling on unmount', async () => {
    const { unmount } = wait(challenge('c1'));
    await advance(2000);
    expect(core.pushStatus).toHaveBeenCalledTimes(1);
    unmount();
    await advance(20000);
    expect(core.pushStatus).toHaveBeenCalledTimes(1);
  });

  it('polls only the new request after a resend, once per interval', async () => {
    const { rerender, result } = wait(challenge('c1'));
    await advance(1500);
    rerender({ current: challenge('c2', 120, '002801') });
    expect(result.current.state).toMatchObject({ kind: 'waiting', number: '002801' });
    await advance(2000);
    expect(polledIds()).toEqual(['c2']);
    await advance(4000);
    expect(polledIds()).toEqual(['c2', 'c2', 'c2']);
  });

  it('keeps waiting when the caller passes an equal challenge as a new object', async () => {
    const { rerender } = wait(challenge('c1'));
    await advance(1500);
    rerender({ current: challenge('c1') });
    await advance(500);
    expect(polledIds()).toEqual(['c1']);
  });
});
