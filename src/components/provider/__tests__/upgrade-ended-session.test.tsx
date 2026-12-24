import { attachAuth, useUpgrade } from '@passflow/react';
import { act, renderHook, waitFor } from '@testing-library/react';
import axios from 'axios';
import { describe, expect, it, vi } from 'vitest';
import {
  cookie,
  deferred,
  endSession,
  json,
  noContent,
  page,
  type Reply,
  signIn,
  usePage,
} from '../../../../tests/unit/support/cookie-page';

const backend = 'https://api.example.test';
const challenged = {
  status: 403,
  data: { error: 'upgrade_required', acr_values: '2', available_factors: ['totp'], totp_digits: 6 },
};

async function setup(mode: 'cookie' | 'json_body' = 'cookie') {
  const opened = vi.fn();
  const net = page({
    settings: { token_delivery: mode },
    provider: {
      backend,
      upgrade: {
        interceptFetch: true,
        renderDialog: ({ open }) => {
          if (open) opened();
          return null;
        },
      },
    },
  });
  net.routes.set('/auth/login', { data: mode === 'cookie' ? cookie('1') : json() });
  const { result } = renderHook(() => ({ ...usePage(), upgrade: useUpgrade() }), { wrapper: net.Provider });
  const core = await signIn(result);
  return { net, result, core, opened };
}

describe('A step-up that starts after the session ended in a cookie tab', () => {
  it('opens no dialog and settles as cancelled, every time', async () => {
    const { net, result, core, opened } = await setup();
    await endSession(core);
    net.requests.length = 0;
    for (let round = 0; round < 2; round++) {
      let settled: unknown;
      await act(async () => {
        settled = await result.current.upgrade.elevate({ acrValues: '2', maxAge: 60 });
      });
      expect(settled).toBeNull();
      expect(result.current.upgrade.status).toBe('idle');
    }
    expect(opened).not.toHaveBeenCalled();
    expect(net.requests).toEqual([]);
  });

  it("gives the app's fetch its own answer, twice", async () => {
    const { net, core, opened } = await setup();
    await endSession(core);
    net.routes.set('/orders', challenged);
    for (let round = 0; round < 2; round++) {
      let status: number | undefined;
      await act(async () => {
        status = (await fetch(`${backend}/orders`)).status;
      });
      expect(status).toBe(403);
    }
    expect(opened).not.toHaveBeenCalled();
    expect(net.calls('/orders')).toHaveLength(2);
  });

  it('gives its own error to an axios request that was on its way when the session ended', async () => {
    const { net, core, opened } = await setup();
    const answer = deferred<Reply>();
    net.routes.set('/orders', answer.promise);
    const client = axios.create({ baseURL: backend });
    const detach = attachAuth(client);
    const settled = vi.fn();
    void client.get('/orders').catch(settled);
    await waitFor(() => expect(net.calls('/orders')).toHaveLength(1));
    await endSession(core);
    await act(async () => {
      answer.resolve(challenged);
    });
    await waitFor(() => expect(settled).toHaveBeenCalledWith(expect.objectContaining({ status: 403 })));
    expect(opened).not.toHaveBeenCalled();
    detach();
  });

  it('leaves a JSON app as it was: the dialog opens', async () => {
    const { net, result, core, opened } = await setup('json_body');
    net.routes.set('/user/logout', noContent);
    await act(async () => {
      await core.logOut();
    });
    expect(core.isAuthenticated()).toBe(false);
    act(() => {
      void result.current.upgrade.elevate({ acrValues: '2', maxAge: 60 });
    });
    await waitFor(() => expect(opened).toHaveBeenCalled());
  });
});
