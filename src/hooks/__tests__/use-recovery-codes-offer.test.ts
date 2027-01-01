import { PassflowError, TokenDeliveryMode, UpgradeCancelledError } from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import { createElement, type PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INERT_UPGRADE_CONTEXT, UpgradeContext } from '@/context/upgrade-context';
import { useRecoveryCodesOffer } from '../use-recovery-codes-offer';

vi.mock('../use-passflow', () => ({ usePassflow: vi.fn() }));
vi.mock('../use-app-settings', () => ({ useAppSettings: vi.fn() }));

import { useAppSettings } from '../use-app-settings';
import { usePassflow } from '../use-passflow';

const getTwoFactorStatus = vi.fn();
const issueRecoveryCodes = vi.fn();
const getDeliveryMode = vi.fn();
const getTokens = vi.fn();
const getParsedTokens = vi.fn();
const settings = (recovery?: { methods: string[] }, more = {}) =>
  vi
    .mocked(useAppSettings)
    .mockReturnValue({ appSettings: { recovery, ...more } } as unknown as ReturnType<typeof useAppSettings>);
const secondsAgo = (seconds: number) => Math.floor(Date.now() / 1000) - seconds;
/** A page with no refresh token, whose access token has these claims. */
const loggedIn = (access_token: Record<string, unknown>) => {
  getTokens.mockResolvedValue({ access_token: 'access' });
  getParsedTokens.mockReturnValue({ access_token });
};

beforeEach(() => {
  vi.resetAllMocks();
  const twoFactor = { issueRecoveryCodes };
  const passflow = { getTwoFactorStatus, twoFactor, getDeliveryMode, getTokens, getParsedTokens };
  vi.mocked(usePassflow).mockReturnValue(passflow as unknown as ReturnType<typeof usePassflow>);
  settings({ methods: ['recovery_code'] });
  getDeliveryMode.mockReturnValue(TokenDeliveryMode.JsonBody);
  getTokens.mockResolvedValue({ access_token: 'access', refresh_token: 'refresh' });
  getTwoFactorStatus.mockResolvedValue({ enabled: false, recovery_codes_remaining: 0 });
  issueRecoveryCodes.mockResolvedValue({ confirmed: true, recovery_codes: ['A', 'B'] });
});

const mounted = async (wrapper?: (props: PropsWithChildren) => React.ReactNode) => {
  const { result } = renderHook(() => useRecoveryCodesOffer(), { wrapper });
  await act(async () => undefined);
  expect(result.current.phase).toBe('closed');
  return result;
};

const opened = async () => {
  const result = await mounted();
  await act(() => result.current.openAfterFirstPasskey());
  return result;
};

describe('useRecoveryCodesOffer', () => {
  it('offers the codes, shows them on request and forgets them at the end', async () => {
    const result = await opened();
    expect(result.current).toMatchObject({ phase: 'offer', codes: [] });
    expect(issueRecoveryCodes).not.toHaveBeenCalled();

    await act(() => result.current.showCodes());
    expect(result.current).toMatchObject({ phase: 'codes', codes: ['A', 'B'], busy: false, error: null });

    act(() => result.current.close());
    expect(result.current).toMatchObject({ phase: 'closed', codes: [] });
  });

  it('makes no offer to a person who has codes left: new ones would replace them', async () => {
    getTwoFactorStatus.mockResolvedValue({ enabled: false, recovery_codes_remaining: 3 });
    expect((await opened()).current.phase).toBe('closed');
  });

  it.each([undefined, { methods: ['email_code'] }])('makes no offer and asks nothing for the setting %j', async (recovery) => {
    settings(recovery);
    expect((await opened()).current.phase).toBe('closed');
    expect(getTwoFactorStatus).not.toHaveBeenCalled();
  });

  it('makes no offer when the codes left cannot be read', async () => {
    getTwoFactorStatus.mockRejectedValue(new Error('Network error'));
    expect((await opened()).current.phase).toBe('closed');
  });

  it('makes one set of codes for two presses at once, and another for a later press', async () => {
    const result = await opened();
    await act(() => Promise.all([result.current.showCodes(), result.current.showCodes()]));
    expect(issueRecoveryCodes).toHaveBeenCalledOnce();

    await act(() => result.current.showCodes());
    expect(issueRecoveryCodes).toHaveBeenCalledTimes(2);
  });

  it('stays on the offer without an error when the person closes the login prompt', async () => {
    issueRecoveryCodes.mockRejectedValue(new UpgradeCancelledError());
    const result = await opened();
    await act(() => result.current.showCodes());
    expect(result.current).toMatchObject({ phase: 'offer', error: null, busy: false });
  });

  it('shows a failure on the offer without its raw text, and the next try clears it', async () => {
    issueRecoveryCodes.mockRejectedValueOnce(
      new PassflowError({ id: 'error.unlisted', message: 'Raw server text', status: 500, location: '', time: '' }),
    );
    const result = await opened();
    await act(() => result.current.showCodes());
    expect(result.current).toMatchObject({ phase: 'offer', error: "We couldn't make your recovery codes. Try again later." });

    await act(() => result.current.showCodes());
    expect(result.current).toMatchObject({ phase: 'codes', error: null });
  });
});

describe('the button of useRecoveryCodesOffer', () => {
  it('says how many codes are left, opens the offer, and counts the new codes at the end', async () => {
    getTwoFactorStatus.mockResolvedValue({ enabled: false, recovery_codes_remaining: 3 });
    const result = await mounted();
    expect(result.current).toMatchObject({ codesLeft: 3, mayLogInAgain: false });

    await act(() => result.current.open());
    expect(result.current.phase).toBe('offer');
    expect(issueRecoveryCodes).not.toHaveBeenCalled();
    await act(() => result.current.showCodes());
    act(() => result.current.close());
    expect(result.current).toMatchObject({ phase: 'closed', codesLeft: 2 });
  });

  it.each([
    ['the app does not take codes', () => settings({ methods: ['email_code'] })],
    ['the status cannot be read', () => getTwoFactorStatus.mockRejectedValue(new Error('Network error'))],
    [
      'the person has an authenticator app',
      () => getTwoFactorStatus.mockResolvedValue({ enabled: true, recovery_codes_remaining: 8 }),
    ],
  ])('has no count, so no button, when %s', async (_case, arrange) => {
    arrange();
    expect((await mounted()).current.codesLeft).toBeNull();
  });

  it('opens with the codes that exist at the press', async () => {
    const result = await mounted();
    getTwoFactorStatus.mockResolvedValue({ enabled: false, recovery_codes_remaining: 8 });
    await act(() => result.current.open());
    expect(result.current).toMatchObject({ phase: 'offer', codesLeft: 8 });
  });

  it.each([
    [
      'an authenticator app was added',
      () => getTwoFactorStatus.mockResolvedValue({ enabled: true, recovery_codes_remaining: 8 }),
    ],
    ['the status cannot be read', () => getTwoFactorStatus.mockRejectedValue(new Error('Network error'))],
  ])('opens nothing and has no count when at the press %s', async (_case, arrange) => {
    const result = await mounted();
    arrange();
    await act(() => result.current.open());
    expect(result.current).toMatchObject({ phase: 'closed', codesLeft: null });
  });

  it('makes no offer to a person with an authenticator app, also with no codes left', async () => {
    getTwoFactorStatus.mockResolvedValue({ enabled: true, recovery_codes_remaining: 0 });
    expect((await opened()).current.phase).toBe('closed');
  });

  const atLevel2 = { acr: '2', iat: secondsAgo(60) };
  it.each([
    ['recent, at level 2', atLevel2, false],
    ['recent, at level 1', { ...atLevel2, acr: '1' }, true],
    ['at level 2, but old', { acr: '2', iat: secondsAgo(700) }, true],
    ['at level 2, with a new token of an old login', { ...atLevel2, auth_time: secondsAgo(700) }, true],
  ])('with no refresh token and a login %s, it knows if a login may come first', async (_case, login, expected) => {
    loggedIn(login);
    expect((await mounted()).current).toMatchObject({ codesLeft: 0, mayLogInAgain: expected });
  });

  it('says nothing about a login where the page does not hold the tokens', async () => {
    getDeliveryMode.mockReturnValue(TokenDeliveryMode.Cookie);
    getTokens.mockResolvedValue(undefined);
    expect((await mounted()).current).toMatchObject({ codesLeft: 0, mayLogInAgain: false });
  });

  describe('in an app with a client secret, which cannot start a login', () => {
    beforeEach(() => settings({ methods: ['recovery_code'] }, { public_client: false }));

    it('opens nothing and says so when a login has to come first', async () => {
      loggedIn({ acr: '1', iat: secondsAgo(60) });
      const result = await opened();
      expect(result.current).toMatchObject({ phase: 'closed', codesLeft: 0, mustLogInFirst: true });
    });

    it('says so also when the press finds the login too old', async () => {
      loggedIn(atLevel2);
      const result = await mounted();
      expect(result.current.mustLogInFirst).toBe(false);
      loggedIn({ acr: '2', iat: secondsAgo(700) });
      await act(() => result.current.open());
      expect(result.current).toMatchObject({ phase: 'closed', codesLeft: 0, mustLogInFirst: true });
    });

    it('works after a recent login at level 2', async () => {
      loggedIn(atLevel2);
      expect((await opened()).current).toMatchObject({ phase: 'offer', codesLeft: 0 });
    });

    it('works with a refresh token', async () => {
      expect((await opened()).current).toMatchObject({ phase: 'offer', codesLeft: 0 });
    });

    it('works when the app opens its own login', async () => {
      loggedIn({ acr: '1', iat: secondsAgo(60) });
      const value = { ...INERT_UPGRADE_CONTEXT, hasOwnSignIn: true };
      const result = await mounted(({ children }) => createElement(UpgradeContext.Provider, { value }, children));
      expect(result.current).toMatchObject({ codesLeft: 0, mayLogInAgain: true });
    });
  });
});
