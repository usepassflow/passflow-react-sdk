import { act, renderHook, waitFor } from '@testing-library/react';
import axios, { type AxiosAdapter, type AxiosError } from 'axios';
import { describe, expect, it } from 'vitest';
import { deferred, type HttpReply } from '@/components/provider/__tests__/support/federated-harness';
import { useAuth } from '@/hooks/use-auth';
import { useBankLockKeys } from '@/hooks/use-bank-lock-keys';
import { useBankLockRequest } from '@/hooks/use-bank-lock-request';
import { usePassflow } from '@/hooks/use-passflow';
import { useUpgrade } from '@/hooks/use-upgrade';
import { keyBlocked, keyFixture, requestFixture, requestId, rights, signStart, tenantId } from '@/test/bank-lock-fixtures';
import { calls, failure, infoPath, openPage, person, provider, settings } from './support/hosted-page';
import { scenario } from './support/hosted-scenarios';

const keysPath = '/user/bank-lock/keys';
const addPath = keysPath + '/add/start';
const requestPath = `/user/bank-lock/tenants/${tenantId}/requests/${requestId}`;
const vetoPath = requestPath + '/veto';
const commitPath = '/auth/session/upgrade';
const changed = { kind: 'load_failed', failure: { kind: 'person_changed' } };

/** The server's step-up challenge travels in a header, which the shared network stub does not send. */
function sendChallengeHeader() {
  const send = axios.defaults.adapter as AxiosAdapter;
  axios.defaults.adapter = (config) =>
    send(config).catch((error: AxiosError) => {
      const { response } = error;
      if (response && [401, 403].includes(response.status) && config.url?.includes('/user/bank-lock/')) {
        response.headers = {
          ...response.headers,
          'www-authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2", max_age=600',
        };
      }
      throw error;
    });
}

function setup(info: HttpReply | Promise<HttpReply> = person(), header = true) {
  const net = openPage('/web/bank-lock', '', info);
  if (header) sendChallengeHeader();
  net.endpoints.set(keysPath, { data: { keys: [keyFixture()] } });
  net.endpoints.set(requestPath, {
    data: requestFixture({ viewer: rights({ can_sign: true, can_veto: true }) }),
  });
  for (const path of [addPath, vetoPath]) net.endpoints.set(path, failure(500));
  net.endpoints.set(requestPath + '/sign/start', { data: signStart() });
  net.endpoints.set('/v2/user/2fa/methods', {
    data: { registered_methods: [{ method: 'totp', reaches_acr_max: '2', requires_prepare: false }], total_count: 1 },
  });
  net.endpoints.set('/user/2fa/status', { data: { enabled: true, totp_digits: 6 } });
  const events: string[] = [];
  const { result } = renderHook(
    () => ({
      core: usePassflow(),
      auth: useAuth(),
      upgrade: useUpgrade(),
      keys: useBankLockKeys(),
      request: useBankLockRequest(tenantId, requestId),
    }),
    {
      wrapper: provider({
        upgrade: {
          renderDialog: () => null,
          onSignInRequired: () => {
            events.push('sign-in');
          },
        },
      }),
    },
  );
  const listed = async () => {
    await net.releaseSettings(settings(net));
    await waitFor(() => expect(result.current.keys.phase.kind).toBe('ready'));
    await waitFor(() => expect(result.current.request.phase.kind).toBe('ready'));
  };
  const ready = async () => {
    await listed();
    await waitFor(() => expect(result.current.auth.isSignedIn).toBe(true));
  };
  const writes = () =>
    net.requests.filter((r) => r.path.startsWith('/user/bank-lock') && r.method.toLowerCase() !== 'get').map((r) => r.path);
  return { net, result, events, listed, ready, writes };
}
type Page = ReturnType<typeof setup>;

const actions = {
  add: ({ result }: Page) => act(() => result.current.keys.add('Desk')),
  'start sign': ({ result }: Page) => act(() => result.current.request.startSign()),
} as const;

describe(scenario('Same person before writing') + ' bank lock', () => {
  it('a page mounted while the session loads can add', async () => {
    const info = deferred<HttpReply>();
    const page = setup(info.promise);
    await page.listed();
    expect(page.result.current.auth.isSignedIn).toBe(false);
    await act(async () => info.resolve(person()));
    await waitFor(() => expect(page.result.current.auth.isSignedIn).toBe(true));
    await actions.add(page);
    expect(page.writes()).toEqual([addPath]);
  });
});

describe(scenario('Same person before writing') + ' bank lock, Try again', () => {
  const pages = [
    ['keys', 'add', keysPath, addPath],
    ['request', 'start sign', requestPath, requestPath + '/sign/start'],
  ] as const;

  describe.each(pages)('%s', (hook, action, readPath, writePath) => {
    const refuse = async (answer: HttpReply) => {
      const page = setup();
      await page.ready();
      page.net.endpoints.set(infoPath, answer);
      await actions[action](page);
      expect(page.result.current[hook].phase).toEqual(changed);
      page.net.requests.length = 0;
      return page;
    };
    const paths = (page: Page) => page.net.requests.map((r) => r.path);

    it('acts for the new person after a change', async () => {
      const page = await refuse(person('other'));
      act(() => page.result.current[hook].reload());
      await waitFor(() => expect(page.result.current[hook].phase.kind).toBe('ready'));
      expect(paths(page)).toEqual([infoPath, readPath]);
      await actions[action](page);
      expect(page.writes()).toEqual([writePath]);
    });
  });
});

describe(scenario('Same person before writing') + ' bank lock, keys of the first person', () => {
  const removal = async ({ result }: Page) => {
    act(() => result.current.keys.askRemove(keyFixture().id));
    await act(() => result.current.keys.confirmRemove());
  };

  it.each([
    ['add', actions.add],
    ['remove', removal],
  ] as const)('are dropped when %s finds another person', async (_name, run) => {
    const page = setup();
    await page.ready();
    expect(page.result.current.keys.keys).toHaveLength(1);
    page.net.endpoints.set(infoPath, person('other'));
    await run(page);
    expect(page.result.current.keys.phase).toEqual(changed);
    expect(page.result.current.keys.keys).toEqual([]);
    expect(page.writes()).toEqual([]);
  });

  it('are dropped on a reload whose session read fails', async () => {
    const page = setup();
    await page.ready();
    page.net.endpoints.set(infoPath, failure(500));
    act(() => page.result.current.keys.reload());
    await waitFor(() => expect(page.result.current.keys.phase).toEqual(changed));
    expect(page.result.current.keys.keys).toEqual([]);
  });
});

describe(scenario('Bank-lock identity change') + ' during the step-up', () => {
  const add = ['add', 'keys', addPath, failure(403, keyBlocked)] as const;
  const veto = ['veto', 'request', vetoPath, { status: 401, data: {} }] as const;
  const challenged = async (name: 'add' | 'veto', path: string, refusal: HttpReply, header = true) => {
    const page = setup(person(), header);
    await page.ready();
    page.net.endpoints.set(path, refusal);
    let done!: Promise<void>;
    if (name === 'veto') act(() => page.result.current.request.ask('veto'));
    act(() => {
      done = name === 'veto' ? page.result.current.request.confirm() : page.result.current.keys.add();
    });
    await waitFor(() => expect(page.result.current.upgrade.status).toBe('challenged'));
    expect(page.writes()).toEqual([path]);
    return { ...page, settled: () => act(() => done) };
  };

  it.each([add])('%s: a person who changes while the code is awaited is named', async (name, hook, path, refusal) => {
    const page = await challenged(name, path, refusal);
    page.net.endpoints.set(infoPath, person('other'));
    await act(async () => {
      await page.result.current.core.hostedSession!.refresh();
    });
    await page.settled();
    expect(page.result.current.upgrade.status).not.toBe('challenged');
    expect(page.result.current[hook].phase).toEqual(changed);
    expect(page.writes()).toEqual([path]);
  });

  it.each([add])('%s: closing the prompt says nothing', async (name, hook, path, refusal) => {
    const page = await challenged(name, path, refusal);
    act(() => page.result.current.upgrade.cancel());
    await page.settled();
    expect(page.result.current[hook].phase).toEqual({ kind: 'naming', name: '' });
  });

  // Without the header core leaves the second try to the hook.
  it.each([veto])('%s is not sent twice when the person changes after the step-up', async (name, hook, path, refusal) => {
    const page = await challenged(name, path, refusal, false);
    page.net.endpoints.set(commitPath, { status: 204, data: undefined });
    // The read that confirms the step-up still names the reader; the next one does not.
    let reads = 0;
    page.net.endpoints.set(infoPath, () => (reads++ === 0 ? person('reader', '2') : person('other')));
    act(() => page.result.current.upgrade.selectFactor('totp'));
    act(() => page.result.current.upgrade.submit('123456'));
    await page.settled();
    expect(calls(page.net, commitPath)).toHaveLength(1);
    expect(page.writes()).toEqual([path]);
    expect(page.result.current[hook].phase).toEqual(changed);
  });
});
