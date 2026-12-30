import type { AppSettings } from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useCompanyLogin } from '../use-company-login';

const passflow = { ssoCompanyLogin: vi.fn() };
vi.mock('../use-passflow', () => ({ usePassflow: () => passflow }));

const email = 'ada@corp.example';
const possible = { company_login: 'possible', connection_id: 'conn-1' };
const required = { company_login: 'required', connection_id: 'conn-1' };
const ssoOn = { enabled: true, only: false, connections: [] };

const setup = (sso: object | undefined = ssoOn) => {
  const open = vi.fn();
  const appSettings = { sso } as unknown as AppSettings;
  const { result } = renderHook(() => useCompanyLogin({ appSettings, open }));
  const ask = async (typed: string | undefined, note = 'A note') => {
    let asked: string | undefined;
    await act(async () => {
      asked = await result.current.ask(typed, note);
    });
    return asked;
  };
  return { result, open, ask };
};

beforeEach(() => {
  vi.resetAllMocks();
});

it('goes on when the address belongs to no company', async () => {
  passflow.ssoCompanyLogin.mockResolvedValue({ company_login: 'none' });
  const { result, open, ask } = setup();
  expect(await ask(email)).toBe('none');
  expect(passflow.ssoCompanyLogin).toHaveBeenCalledWith(email);
  expect(result.current.offer).toBeNull();
  expect(open).not.toHaveBeenCalled();
});

it('offers a possible login, and goes on when the same address is asked about again', async () => {
  passflow.ssoCompanyLogin.mockResolvedValue(possible);
  const { result, open, ask } = setup();
  expect(await ask(email)).toBe('offered');
  expect(result.current.offer).toEqual({ connectionId: 'conn-1', note: 'A note' });
  act(() => result.current.clearOffer());
  expect(result.current.offer).toBeNull();

  expect(await ask(email, 'Another note')).toBe('none');
  expect(result.current.offer).toEqual({ connectionId: 'conn-1', note: 'Another note' });
  expect(passflow.ssoCompanyLogin).toHaveBeenCalledTimes(1);
  expect(open).not.toHaveBeenCalled();
});

it('opens a required login at once, and again without a new call', async () => {
  passflow.ssoCompanyLogin.mockResolvedValue(required);
  const { result, open, ask } = setup();
  expect(await ask(email)).toBe('opened');
  expect(await ask(email)).toBe('opened');
  expect(result.current.openRequired(email)).toBe(true);
  expect(open.mock.calls).toEqual([
    ['conn-1', email],
    ['conn-1', email],
    ['conn-1', email],
  ]);
  expect(passflow.ssoCompanyLogin).toHaveBeenCalledTimes(1);
  expect(result.current.offer).toBeNull();
});

it('asks again for another address', async () => {
  passflow.ssoCompanyLogin.mockResolvedValue(possible);
  const { ask } = setup();
  await ask(email);
  expect(await ask('bob@corp.example')).toBe('offered');
  expect(passflow.ssoCompanyLogin).toHaveBeenCalledTimes(2);
});

it('takes a failed call for "none" and does not keep it', async () => {
  passflow.ssoCompanyLogin.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(possible);
  const { result, ask } = setup();
  expect(await ask(email)).toBe('none');
  expect(result.current.isAsking).toBe(false);
  expect(result.current.offer).toBeNull();
  expect(await ask(email)).toBe('offered');
});

it('goes on after 5 seconds without an answer, and does not keep a late one', async () => {
  vi.useFakeTimers();
  try {
    let answer: (value: unknown) => void = () => undefined;
    passflow.ssoCompanyLogin.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { result, open } = setup();
    let asked: string | undefined;
    act(() => {
      void result.current.ask(email, 'A note').then((value) => {
        asked = value;
      });
    });
    await act(() => vi.advanceTimersByTimeAsync(4999));
    expect(result.current.isAsking).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(asked).toBe('none');
    expect(result.current.isAsking).toBe(false);

    await act(async () => answer(required));
    expect(result.current.openRequired(email)).toBe(false);
    expect(result.current.offer).toBeNull();
    expect(open).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('says when the server refuses the address itself', async () => {
  passflow.ssoCompanyLogin.mockRejectedValue({ id: 'error.api.request.body.email.invalid', status: 400 });
  const { ask } = setup();
  expect(await ask(email)).toBe('invalid-email');
});

it('stops when the server cannot check the address now, and asks again', async () => {
  passflow.ssoCompanyLogin
    .mockRejectedValueOnce({ id: 'error.rate_limit.unavailable', status: 503 })
    .mockResolvedValueOnce(possible);
  const { ask } = setup();
  expect(await ask(email)).toBe('unavailable');
  expect(await ask(email)).toBe('offered');
});

it.each([
  ['no SSO', undefined, email],
  ['SSO only', { ...ssoOn, only: true }, email],
  ['a username', ssoOn, 'ada'],
  ['no email', ssoOn, undefined],
])('asks nothing with %s', async (_, sso, typed) => {
  const open = vi.fn();
  const appSettings = { sso } as unknown as AppSettings;
  const { result } = renderHook(() => useCompanyLogin({ appSettings, open }));
  expect(await result.current.ask(typed, 'A note')).toBe('none');
  expect(passflow.ssoCompanyLogin).not.toHaveBeenCalled();
});

it('is asking until the answer comes', async () => {
  let answer: (value: unknown) => void = () => undefined;
  passflow.ssoCompanyLogin.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const { result } = setup();
  act(() => void result.current.ask(email, 'A note'));
  expect(result.current.isAsking).toBe(true);
  await act(async () => answer(possible));
  expect(result.current.isAsking).toBe(false);
});

it('opens nothing in an app with SSO off, also when a refusal names a connection', () => {
  const { result, open } = setup({ ...ssoOn, enabled: false });
  expect(result.current.openRequired(email, 'conn-1')).toBe(false);
  expect(open).not.toHaveBeenCalled();
});

it('opens the connection a refusal named, and keeps it for that identifier only', () => {
  const { result, open } = setup();
  expect(result.current.openRequired('ada')).toBe(false);
  expect(result.current.openRequired('ada', 'conn-2')).toBe(true);
  // A username is no login hint.
  expect(open).toHaveBeenLastCalledWith('conn-2', undefined);
  expect(result.current.openRequired('ada')).toBe(true);
  expect(result.current.openRequired('bob')).toBe(false);
  expect(open).toHaveBeenCalledTimes(2);
  expect(passflow.ssoCompanyLogin).not.toHaveBeenCalled();
});
