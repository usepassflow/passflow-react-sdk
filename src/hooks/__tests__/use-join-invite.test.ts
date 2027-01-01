import { PassflowError } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useJoinInvite } from '../use-join-invite';

vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

describe('useJoinInvite', () => {
  const mockPassflow = {
    joinInvitation: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usePassflow).mockReturnValue(mockPassflow as ReturnType<typeof usePassflow>);
  });

  it('accepts an invitation, returns its answer and clears loading state', async () => {
    const answer = { access_token: 'access', refresh_token: 'refresh' };
    mockPassflow.joinInvitation.mockResolvedValue(answer);
    const { result } = renderHook(() => useJoinInvite());

    await act(async () => {
      expect(await result.current.fetch('invite-token')).toBe(answer);
    });

    expect(mockPassflow.joinInvitation).toHaveBeenCalledWith('invite-token');
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(false);
    expect(result.current.error).toBe('');
  });

  it('returns an emailed-code step as it is, for the caller to ask for the code', async () => {
    const step = { challenge_id: 'join-challenge', email_verification_required: true, message: 'We sent a code.' };
    mockPassflow.joinInvitation.mockResolvedValue(step);
    const { result } = renderHook(() => useJoinInvite());

    await act(async () => {
      expect(await result.current.fetch('invite-token')).toBe(step);
    });
  });

  it('exposes safe copy and restores actions after a failure', async () => {
    mockPassflow.joinInvitation.mockRejectedValue(new Error('token has invalid claims'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = renderHook(() => useJoinInvite());

    await act(async () => {
      expect(await result.current.fetch('invite-token')).toBeNull();
    });

    expect(consoleError).toHaveBeenCalledWith('[passflow] accepting invitation failed', expect.any(Error));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(true);
    expect(result.current.error).toBe("We couldn't accept this invitation. Try again.");
    expect(result.current.error).not.toContain('invalid claims');
    consoleError.mockRestore();
  });

  it('with a hosted session, shows the SDK text for an unverified email or an unreadable invitation, else the server message of a 400 or 403', async () => {
    vi.mocked(usePassflow).mockReturnValue({ ...mockPassflow, hostedSession: {} } as unknown as ReturnType<typeof usePassflow>);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = renderHook(() => useJoinInvite());
    const domainMessage = 'Votre adresse ne peut pas rejoindre ce domaine.';

    for (const [id, status, message, shown] of [
      [
        'error.api.invite.email.unverified',
        403,
        'Server text',
        "Your email address isn't verified yet. To accept this invitation, switch accounts and log in again.",
      ],
      ['error.invite.email.domain_not_allowed', 403, domainMessage, domainMessage],
      ['error.api.token.parse.error', 400, 'Invalid token', 'This invitation link is invalid or has expired.'],
      ['error.token.invalid.error', 400, 'Invalid token', 'This invitation link is invalid or has expired.'],
      ['error.token.invalid.error', 401, 'Invalid token', "We couldn't accept this invitation. Try again."],
      ['error.invalid.invite.token.bad.invitee', 400, 'No inviter', 'This invitation link is invalid or has expired.'],
      ['error.invalid.invite.token.bad.invitee', 500, 'Server error', "We couldn't accept this invitation. Try again."],
    ] as const) {
      mockPassflow.joinInvitation.mockRejectedValue(new PassflowError({ id, message, status, location: '', time: '' }));
      await act(async () => {
        expect(await result.current.fetch('invite-token')).toBeNull();
      });
      expect(result.current.error).toBe(shown);
    }
    consoleError.mockRestore();
  });

  it('announces loading while the request is pending', async () => {
    let resolveJoin: (() => void) | undefined;
    mockPassflow.joinInvitation.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveJoin = resolve;
      }),
    );
    const { result } = renderHook(() => useJoinInvite());

    let request: Promise<unknown>;
    act(() => {
      request = result.current.fetch('invite-token');
    });

    await waitFor(() => expect(result.current.isLoading).toBe(true));
    resolveJoin?.();
    await act(async () => request);
    expect(result.current.isLoading).toBe(false);
  });
});
