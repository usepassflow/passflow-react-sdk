import type { AppSettings, PassflowConfig } from '@passflow/core';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { StrictMode, useContext } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { PassflowContext, type PassflowContextType } from '@/context';
import { handOffScopes, withScope } from '@/utils/hand-off';
import { appSettingsFixture, passflowSettingsFixture, stubBrowserApis } from '../../../tests/unit/support/passflow-fixtures';
import { useAppSettings } from '../use-app-settings';

// Core is real except for two seams: constructions are counted, and the app's settings come from the test.
const core = vi.hoisted(() => ({
  constructions: [] as unknown[],
  settingsCalls: [] as Array<string | undefined>,
  appSettings: (_appId: string | undefined): Promise<unknown> => Promise.resolve({}),
}));

vi.mock('@passflow/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@passflow/core')>();
  class CountingPassflow extends actual.Passflow {
    constructor(config: PassflowConfig) {
      super(config);
      core.constructions.push(config);
    }
    async getAppSettings() {
      core.settingsCalls.push(this.appId);
      return (await core.appSettings(this.appId)) as AppSettings;
    }
    async getPasswordPolicySettings() {
      return passflowSettingsFixture.password_policy as never;
    }
  }
  return { ...actual, Passflow: CountingPassflow };
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
};

type Reply = { status: number; body?: unknown };
let answerFetch: (path: string, init?: RequestInit) => Promise<Reply>;
const fetchedPaths: string[] = [];

const installFetch = () => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(raw, window.location.origin).pathname;
    fetchedPaths.push(path);
    const reply = await answerFetch(path, init);
    return new Response(JSON.stringify(reply.body ?? {}), {
      status: reply.status,
      headers: { 'content-type': 'application/json' },
    });
  });
};

type Observed = {
  scopes?: string[];
  appSettingsSeen: Array<AppSettings | null>;
  context?: PassflowContextType;
};
let observed: Observed;

const Probe = () => {
  const { appSettings, scopes } = useAppSettings();
  observed.scopes = scopes;
  observed.context = useContext(PassflowContext);
  observed.appSettingsSeen.push(appSettings);
  return null;
};

const flush = () => act(async () => {});

beforeEach(() => {
  stubBrowserApis();
  installFetch();
  answerFetch = async () => ({ status: 404 });
  fetchedPaths.length = 0;
  core.constructions.length = 0;
  core.settingsCalls.length = 0;
  core.appSettings = async () => appSettingsFixture;
  observed = { appSettingsSeen: [] };
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('useAppSettings with app-id discovery', () => {
  it('pending discovery is not loaded', async () => {
    const discovery = deferred<Reply>();
    answerFetch = (path) => (path === '/settings' ? discovery.promise : Promise.resolve({ status: 404 }));

    render(
      <PassflowProvider url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );
    await flush();

    expect(observed.appSettingsSeen.every((seen) => seen === null)).toBe(true);
    expect(core.settingsCalls).toEqual([]);

    await act(async () => {
      discovery.resolve({ status: 200, body: { login_app: { app_id: 'discovered-app' } } });
    });

    await waitFor(() =>
      expect(observed.context?.state.appSettings?.auth_strategies).toEqual(appSettingsFixture.auth_strategies),
    );
    expect(core.settingsCalls).toEqual(['discovered-app']);
    expect(observed.context?.state.appId).toBe('discovered-app');
  });
});

describe('useAppSettings settings dispatch', () => {
  it('leaves values written while the settings request was pending in place', async () => {
    const settings = deferred<unknown>();
    core.appSettings = () => settings.promise;

    render(
      <PassflowProvider appId='known-app' url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );
    await waitFor(() => expect(core.settingsCalls).toEqual(['known-app']));

    // Another writer updates the state while the settings request is open.
    await act(async () => {
      const context = observed.context!;
      context.dispatch({ type: 'SET_PASSFLOW_STATE', payload: { ...context.state, scopes: ['openid', 'email'] } });
    });
    await act(async () => {
      settings.resolve(appSettingsFixture);
    });

    await waitFor(() => expect(observed.context?.state.appSettings).toEqual(appSettingsFixture));
    expect(observed.context?.state.scopes).toEqual(['openid', 'email']);
    expect(observed.context?.state.appId).toBe('known-app');
  });
});

describe('PassflowProvider instance under StrictMode', () => {
  it('settings arriving and an equal scopes array build no new instance', async () => {
    const settings = deferred<unknown>();
    core.appSettings = () => settings.promise;

    const view = render(
      <StrictMode>
        <PassflowProvider
          appId='known-app'
          url='https://auth.example.com'
          scopes={['openid', 'profile']}
          signInRequired={false}
        >
          <Probe />
        </PassflowProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(core.settingsCalls.length).toBeGreaterThan(0));
    const built = core.constructions.length;
    const instance = observed.context?.passflow;

    await act(async () => {
      settings.resolve(appSettingsFixture);
    });
    await waitFor(() => expect(observed.context?.state.passwordPolicy).not.toBeNull());
    expect(core.constructions.length).toBe(built);

    await act(async () => {
      const context = observed.context!;
      context.dispatch({ type: 'SET_PASSFLOW_STATE', payload: { ...context.state, scopes: ['openid', 'profile'] } });
    });
    view.rerender(
      <StrictMode>
        <PassflowProvider
          appId='known-app'
          url='https://auth.example.com'
          scopes={['openid', 'profile']}
          signInRequired={false}
        >
          <Probe />
        </PassflowProvider>
      </StrictMode>,
    );
    await flush();

    expect(core.constructions.length).toBe(built);
    expect(observed.context?.passflow).toBe(instance);
  });
});

describe('useAppSettings after discovery', () => {
  it('discovery that finds no app id gives the empty default settings', async () => {
    render(
      <PassflowProvider url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );

    await waitFor(() => expect(observed.context?.state.appSettings).toEqual({}));
    expect(observed.context?.state.isDiscoveringAppId).toBe(false);
    expect(observed.context?.state.appId).toBeUndefined();
    expect(core.settingsCalls).toEqual([]);
    expect(fetchedPaths).toContain('/settings');
  });

  it('discovery ending builds no new instance', async () => {
    render(
      <PassflowProvider url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );
    const built = core.constructions.length;

    await waitFor(() => expect(observed.context?.state.appSettings).toEqual({}));

    expect(core.constructions.length).toBe(built);
  });

  it('an app link under an OIDC parent with no session reaches the sign-in form with settings', async () => {
    window.history.replaceState(null, '', '/web?appid=known-app&parent_challenge_id=parent-1');
    answerFetch = async (path) => (path === '/auth/session/exchange' ? { status: 401 } : { status: 404 });
    const appId = new URLSearchParams(window.location.search).get('appid') ?? undefined;

    render(
      <PassflowProvider appId={appId} url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );

    await waitFor(() =>
      expect(observed.context?.state.appSettings?.auth_strategies).toEqual(appSettingsFixture.auth_strategies),
    );
    expect(fetchedPaths).toContain('/auth/session/exchange');
    expect(core.settingsCalls).toEqual(['known-app']);
  });
});

describe('PassflowProvider construction-time options', () => {
  it('a new tokenExchange object on rerender builds no new instance', async () => {
    const view = render(
      <PassflowProvider
        appId='known-app'
        url='https://auth.example.com'
        tokenExchange={{ enabled: false }}
        signInRequired={false}
      >
        <Probe />
      </PassflowProvider>,
    );
    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    const built = core.constructions.length;
    const instance = observed.context?.passflow;

    view.rerender(
      <PassflowProvider
        appId='known-app'
        url='https://auth.example.com'
        tokenExchange={{ enabled: false }}
        signInRequired={false}
      >
        <Probe />
      </PassflowProvider>,
    );
    await flush();

    expect(core.constructions.length).toBe(built);
    expect(observed.context?.passflow).toBe(instance);
  });

  it('an instance built later still gets the options from mount', async () => {
    const mountExchange = { enabled: false };
    const view = render(
      <PassflowProvider
        appId='known-app'
        url='https://auth.example.com'
        keyStoragePrefix='mount'
        tokenExchange={mountExchange}
        signInRequired={false}
      >
        <Probe />
      </PassflowProvider>,
    );
    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    view.rerender(
      <PassflowProvider
        appId='known-app'
        url='https://auth.example.com'
        keyStoragePrefix='later'
        tokenExchange={{ enabled: true }}
        signInRequired={false}
      >
        <Probe />
      </PassflowProvider>,
    );
    const built = core.constructions.length;

    await act(async () => {
      observed.context!.dispatch({ type: 'SET_PASSFLOW_STATE', payload: { appId: 'other-app' } });
    });

    expect(core.constructions.length).toBe(built + 1);
    const latest = core.constructions.at(-1) as PassflowConfig;
    expect(latest.appId).toBe('other-app');
    expect(latest.keyStoragePrefix).toBe('mount');
    expect(latest.tokenExchange).toBe(mountExchange);
  });

  it('an equal scopes array written to the state builds no new instance', async () => {
    render(
      <PassflowProvider appId='known-app' url='https://auth.example.com' scopes={['openid', 'profile']} signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );
    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    const built = core.constructions.length;

    await act(async () => {
      observed.context!.dispatch({ type: 'SET_PASSFLOW_STATE', payload: { scopes: ['openid', 'profile'] } });
    });
    expect(core.constructions.length).toBe(built);

    await act(async () => {
      observed.context!.dispatch({ type: 'SET_PASSFLOW_STATE', payload: { scopes: ['openid', 'profile', 'offline'] } });
    });
    expect(core.constructions.length).toBe(built + 1);
  });
});

// What the hosted login passes: the scopes the app asked for, and sign-in scopes with `offline`.
const HostedProvider = ({ appId, requested }: { appId?: string; requested?: string[] }) => {
  const handOff = { scopes: requested, state: 'app-state' };
  return (
    <PassflowProvider
      appId={appId}
      url='https://auth.example.com'
      handOff={handOff}
      scopes={withScope(handOffScopes(handOff) ?? [], 'offline')}
      signInRequired={false}
    >
      <Probe />
    </PassflowProvider>
  );
};

const discoveryAnswers = (body: unknown) => {
  answerFetch = async (path) => (path === '/settings' ? { status: 200, body } : { status: 404 });
};

describe('hand-off scopes', () => {
  it('discovery fills unset hand-off scopes from the login app, with openid, and sign-in scopes with offline', async () => {
    discoveryAnswers({ login_app: { app_id: 'discovered-app', scopes: ['openid', 'email', 'profile'] } });
    core.appSettings = async () => ({ ...appSettingsFixture, defaults: { scopes: ['openid', 'phone'] } });

    render(<HostedProvider />);

    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    expect(observed.context?.state.handOff).toEqual({ scopes: ['openid', 'email', 'profile'], state: 'app-state' });
    expect(observed.context?.state.scopes).toEqual(['openid', 'email', 'profile', 'offline']);
  });

  it('discovery leaves requested hand-off scopes alone', async () => {
    discoveryAnswers({ login_app: { app_id: 'discovered-app', scopes: ['openid', 'email', 'profile'] } });

    render(<HostedProvider requested={['openid']} />);

    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    expect(observed.context?.state.appId).toBe('discovered-app');
    expect(observed.context?.state.handOff?.scopes).toEqual(['openid']);
    expect(observed.context?.state.scopes).toEqual(['openid', 'offline']);
  });

  it('a failed discovery leaves the default hand-off scopes', async () => {
    render(<HostedProvider />);

    await waitFor(() => expect(observed.context?.state.appSettings).toEqual({}));
    expect(observed.context?.state.handOff?.scopes).toBeUndefined();
    expect(handOffScopes(observed.context?.state.handOff)).toEqual(['openid', 'profile']);
    expect(observed.context?.state.scopes).toEqual(['openid', 'profile', 'offline']);
  });

  it('without a hand-off, discovery leaves configured scopes alone', async () => {
    discoveryAnswers({ login_app: { app_id: 'discovered-app', scopes: ['openid', 'email'] } });

    render(
      <PassflowProvider url='https://auth.example.com' scopes={['openid', 'profile']} signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );

    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    expect(observed.scopes).toEqual(['openid', 'profile']);
    expect((core.constructions.at(-1) as PassflowConfig).scopes).toEqual(['openid', 'profile']);
    expect(observed.context?.state.handOff).toBeUndefined();
  });

  it('without a hand-off, settings defaults fill only unset scopes as before', async () => {
    core.appSettings = async () => ({ ...appSettingsFixture, defaults: { scopes: ['phone'] } });

    render(
      <PassflowProvider appId='known-app' url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );

    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    expect(observed.context?.state.scopes).toEqual(['phone']);
  });

  it('without a hand-off, a PKCE app signs in with the settings defaults plus openid and offline', async () => {
    core.appSettings = async () => ({
      ...appSettingsFixture,
      pkce_enabled: true,
      defaults: { scopes: ['email'] },
    });

    render(
      <PassflowProvider appId='known-app' url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );

    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    expect(observed.context?.state.scopes).toEqual(['email', 'openid', 'offline']);
    expect((core.constructions.at(-1) as PassflowConfig).scopes).toEqual(['email', 'openid', 'offline']);
  });

  it('on an app link, a PKCE app keeps offline out of the hand-off scopes', async () => {
    core.appSettings = async () => ({
      ...appSettingsFixture,
      pkce_enabled: true,
      defaults: { scopes: ['openid', 'email', 'profile'] },
    });

    render(<HostedProvider appId='known-app' />);

    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    expect(observed.context?.state.handOff?.scopes).toEqual(['openid', 'email', 'profile']);
    expect(observed.context?.state.scopes).toEqual(['openid', 'email', 'profile', 'offline']);
  });

  it('on an app link, settings defaults fill the hand-off scopes; an unchanged sign-in set builds no new instance', async () => {
    core.appSettings = async () => ({ ...appSettingsFixture, defaults: { scopes: ['openid', 'profile'] } });

    render(<HostedProvider appId='known-app' />);
    const built = core.constructions.length;

    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    expect(observed.context?.state.handOff?.scopes).toEqual(['openid', 'profile']);
    expect(observed.context?.state.scopes).toEqual(['openid', 'profile', 'offline']);
    expect(core.constructions.length).toBe(built);
  });

  it('on an app link, settings defaults that change the sign-in set build one new instance', async () => {
    core.appSettings = async () => ({ ...appSettingsFixture, defaults: { scopes: ['openid', 'email', 'profile'] } });

    render(<HostedProvider appId='known-app' />);
    const built = core.constructions.length;

    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    expect(observed.context?.state.scopes).toEqual(['openid', 'email', 'profile', 'offline']);
    expect(core.constructions.length).toBe(built + 1);
  });

  it('scopes found while the settings request was pending are not overwritten by the defaults', async () => {
    const settings = deferred<unknown>();
    core.appSettings = () => settings.promise;

    render(<HostedProvider appId='known-app' />);
    await waitFor(() => expect(core.settingsCalls).toEqual(['known-app']));

    await act(async () => {
      observed.context!.dispatch({ type: 'SET_FOUND_SCOPES', found: ['openid', 'email'] });
    });
    await act(async () => {
      settings.resolve({ ...appSettingsFixture, defaults: { scopes: ['openid', 'phone'] } });
    });

    await waitFor(() => expect(observed.context?.state.appSettings).not.toBeNull());
    expect(observed.context?.state.handOff?.scopes).toEqual(['openid', 'email']);
    expect(observed.context?.state.scopes).toEqual(['openid', 'email', 'offline']);
    expect(observed.context?.state.appId).toBe('known-app');
  });
});

describe('REQ-4 shared app settings load', () => {
  it.each([true, false])('reports one held request to an original and a late consumer (success=%s)', async (success) => {
    const held = deferred<void>();
    core.appSettings = async () => {
      await held.promise;
      if (!success) throw new Error('Settings unavailable');
      return appSettingsFixture;
    };
    const values = new Map<string, ReturnType<typeof useAppSettings>>();
    function Consumer({ id }: { id: string }) {
      values.set(id, useAppSettings());
      return null;
    }
    const tree = (late: boolean) => (
      <PassflowProvider url='https://auth.example.com' appId='shared' signInRequired={false}>
        <Consumer id='first' />
        {late && <Consumer id='late' />}
      </PassflowProvider>
    );
    const view = render(tree(false));
    await waitFor(() => expect(values.get('first')?.isLoading).toBe(true));
    view.rerender(tree(true));
    expect(values.get('late')?.isLoading).toBe(true);
    await act(async () => held.resolve());
    await waitFor(() => expect(values.get('late')?.isLoading).toBe(false));
    for (const value of values.values()) {
      expect(value.isLoading).toBe(false);
      expect(value.isError).toBe(!success);
      if (success) expect(value.appSettings).toEqual(appSettingsFixture);
      else expect(value.error).not.toBe('');
    }
    expect(values.get('late')?.error).toBe(values.get('first')?.error);
    expect(core.settingsCalls).toEqual(['shared']);
    if (!success) {
      act(() => values.get('late')!.reset());
      expect(values.get('first')?.isError).toBe(false);
      expect(values.get('first')?.error).toBe('');
    }
  });

  it('a read refused with a setup error reports the setup text', async () => {
    core.appSettings = async () => {
      throw { id: 'error.api.origin.not.allowed', message: 'Operator detail', status: 403 };
    };
    render(
      <PassflowProvider appId='known-app' url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );
    await waitFor(() => expect(observed.context?.state.hasSettingsError).toBe(true));
    expect(observed.context?.state.settingsErrorMessage).toBe(
      'This service is not set up correctly. Contact its administrator.',
    );
  });

  it('an old settings failure cannot replace the new app’s successful load', async () => {
    const old = deferred<void>();
    core.appSettings = async (id) => {
      if (id === 'a') {
        await old.promise;
        throw new Error('old app failed');
      }
      return { ...appSettingsFixture, id };
    };
    render(
      <PassflowProvider appId='a' url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );
    await waitFor(() => expect(core.settingsCalls).toEqual(['a']));
    act(() => observed.context!.dispatch({ type: 'SET_PASSFLOW_STATE', payload: { appId: 'b' } }));
    await waitFor(() => expect(observed.context?.state.appSettings?.id).toBe('b'));
    await act(async () => old.resolve());
    expect(observed.context?.state.appSettings?.id).toBe('b');
    expect(observed.context?.state.hasSettingsError).toBe(false);
    expect(observed.context?.state.isLoadingSettings).toBe(false);
  });
});

describe('REQ-2 scope selection', () => {
  it.each([
    ['known-app', undefined],
    ['known-app', []],
    [undefined, []],
  ] as const)('keeps missing and empty server scopes unset (appId=%s, defaults=%j)', async (appId, scopes) => {
    discoveryAnswers({ login_app: { app_id: 'discovered-app', scopes: [] } });
    core.appSettings = async () => ({ ...appSettingsFixture, name: 'ready', defaults: { scopes } });
    render(
      <PassflowProvider appId={appId} url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );
    await waitFor(() => expect(observed.context?.state.appSettings?.name).toBe('ready'));
    expect(observed.scopes).toBeUndefined();
    expect((core.constructions.at(-1) as PassflowConfig).scopes).toBeUndefined();
  });

  it('keeps an explicitly empty app list even when both server sources offer scopes', async () => {
    discoveryAnswers({ login_app: { app_id: 'discovered-app', scopes: ['email'] } });
    core.appSettings = async () => ({ ...appSettingsFixture, name: 'ready', defaults: { scopes: ['profile'] } });
    render(
      <PassflowProvider scopes={[]} url='https://auth.example.com' signInRequired={false}>
        <Probe />
      </PassflowProvider>,
    );
    await waitFor(() => expect(observed.context?.state.appSettings?.name).toBe('ready'));
    expect(observed.scopes).toEqual([]);
  });

  it('signs in with requested hand-off scopes plus offline without a scopes prop', async () => {
    core.appSettings = async () => ({ ...appSettingsFixture, name: 'ready', defaults: { scopes: ['phone'] } });
    render(
      <PassflowProvider
        appId='known-app'
        url='https://auth.example.com'
        handOff={{ scopes: ['email'], state: 'app' }}
        signInRequired={false}
      >
        <Probe />
      </PassflowProvider>,
    );
    await waitFor(() => expect(observed.context?.state.appSettings?.name).toBe('ready'));
    expect(observed.scopes).toEqual(['email', 'offline']);
  });
});
