import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useSsoStart } from '../use-sso-start';

const passflow = { subscribe: vi.fn(), unsubscribe: vi.fn() };
vi.mock('../use-passflow', () => ({ usePassflow: () => passflow }));

it.each([['ada@corp.example'], [undefined]])('starts the connection with the login hint %s', (loginHint) => {
  const begin = vi.fn();
  const { result } = renderHook(() => useSsoStart(begin));
  act(() => result.current.startSso('conn-1', loginHint));
  expect(begin).toHaveBeenCalledExactlyOnceWith('conn-1', loginHint);
  expect(result.current.pendingId).toBe('conn-1');
});
