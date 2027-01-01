import { act, renderHook } from '@testing-library/react';
import { type PropsWithChildren, StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PassflowContext, type PassflowContextType, SearchContext, type SearchSource } from '@/context';
import { useCompanyRefusal } from '../use-company-refusal';

const message = 'To use this email address, log in through your company.';
const refused = 'error=error.company.login_required&message=Server+text&connection_id=conn-1';
const kept = 'appid=app-1&parent_challenge_id=parent-1&redirectto=%2Fhome';

const open = async (search: string, { hosted, source }: { hosted?: object; source?: SearchSource } = {}) => {
  window.history.replaceState(null, '', `/signin?${search}`);
  const context = { hosted } as unknown as PassflowContextType;
  const wrapper = ({ children }: PropsWithChildren) => {
    const inFlow = source ? <SearchContext.Provider value={source}>{children}</SearchContext.Provider> : children;
    return (
      <StrictMode>
        <PassflowContext.Provider value={context}>{inFlow}</PassflowContext.Provider>
      </StrictMode>
    );
  };
  const view = renderHook(() => useCompanyRefusal(), { wrapper });
  await act(async () => undefined);
  return view;
};

afterEach(() => window.history.replaceState(null, '', '/'));

it('reads the refusal once and takes only its values out of the address', async () => {
  const { result, rerender } = await open(`${kept}&${refused}&connection=conn-9&iss=https%3A%2F%2Fauth.example.com`);
  expect(result.current).toEqual({ message, scope: 'form', connectionId: 'conn-1' });
  expect(window.location.search).toBe(`?${kept}&prompt=login`);
  rerender();
  expect(result.current?.message).toBe(message);
});

it('has no connection when the address names none', async () => {
  const { result } = await open('error=error.company.login_required');
  expect(result.current).toEqual({ message, scope: 'form' });
});

it('asks an invited person to open the invitation again', async () => {
  const { result } = await open(refused, { hosted: { invitationReturn: { current: 'https://app.example.com' } } });
  expect(result.current?.message).toBe(`${message} To join, open your invitation link again.`);
});

it('asks for the form on a page that judges its session, in the same write', async () => {
  const replaceState = vi.spyOn(window.history, 'replaceState');
  await open(`appid=app-1&${refused}&connection=conn-9`, {
    hosted: { pageSession: { status: 'signed-in' }, invitationReturn: { current: undefined } },
  });
  const written = replaceState.mock.calls.slice(1).map(([, , url]) => String(url));
  replaceState.mockRestore();
  expect(written.length).toBeGreaterThan(0);
  expect(new Set(written)).toEqual(new Set(['/signin?appid=app-1&prompt=login']));
});

it('cleans the address of the page too when the flow keeps its own', async () => {
  const write = vi.fn();
  await open(`appid=app-1&${refused}`, { source: { read: () => '?appid=app-1', write } });
  expect(write).toHaveBeenCalledWith('?appid=app-1', { replace: true });
  expect(window.location.search).toBe('?appid=app-1');
});

it('leaves any other error alone', async () => {
  const search = 'error=error.sso.unavailable&connection_id=conn-1';
  const { result } = await open(search);
  expect(result.current).toBeNull();
  expect(window.location.search).toBe(`?${search}`);
});
