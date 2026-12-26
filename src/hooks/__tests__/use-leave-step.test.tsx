import { renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PassflowContext } from '@/context';
import { useLeaveStep } from '../use-leave-step';

const { navigate, clearPartialAuthState } = vi.hoisted(() => ({ navigate: vi.fn(), clearPartialAuthState: vi.fn() }));
const passflow = { twoFactor: { clearPartialAuthState } };
vi.mock('../use-passflow', () => ({ usePassflow: () => passflow }));
vi.mock('../use-navigation', () => ({ useNavigation: () => ({ navigate }) }));

const search = '?appid=app&invite_token=invitation';

const leaveStep = (judgesSession: boolean) => {
  const hosted = judgesSession ? { pageSession: 'signed-out', clearLanding: vi.fn() } : undefined;
  const wrapper = ({ children }: PropsWithChildren) => (
    <PassflowContext.Provider value={{ hosted } as never}>{children}</PassflowContext.Provider>
  );
  return renderHook(() => useLeaveStep('/signin'), { wrapper }).result.current;
};

describe('useLeaveStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', `/two-factor-verify${search}`);
  });

  it.each([
    ['a page that judges the hosted session', true, { appid: 'app', prompt: 'login' }],
    ['any other page', false, { appid: 'app' }],
  ])(
    'dropInvitation on %s drops the invitation and the pending second factor, and takes the place of the page left',
    (_page, judgesSession, kept) => {
      leaveStep(judgesSession)(search, { dropInvitation: true });
      expect(clearPartialAuthState).toHaveBeenCalledTimes(1);
      const [{ to, search: left, replace }] = navigate.mock.calls[0] as [{ to: string; search: string; replace: boolean }];
      expect(to).toBe('/signin');
      expect(replace).toBe(true);
      expect(Object.fromEntries(new URLSearchParams(left))).toEqual(kept);
    },
  );

  it('any other exit keeps the search and the pending second factor on a page with tokens, and adds to the history', () => {
    leaveStep(false)(search);
    expect(clearPartialAuthState).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith({ to: '/signin', search, replace: false });
  });

  it('any other exit adds to the history on a page that judges the hosted session', () => {
    leaveStep(true)(search);
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/signin', replace: false }));
  });

  it('dropInvitation with no search to keep passes none', () => {
    leaveStep(false)(undefined, { dropInvitation: true });
    expect(navigate).toHaveBeenCalledWith({ to: '/signin', search: undefined, replace: true });
  });
});
