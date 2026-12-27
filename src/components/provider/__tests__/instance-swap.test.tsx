import { type AppSettings, Passflow } from '@passflow/core';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useMembership } from '@/hooks/use-membership';
import { usePassflow } from '@/hooks/use-passflow';
import { useUser } from '@/hooks/use-user';
import { PassflowProvider } from '../passflow-provider';
import { jwt } from './support/federated-harness';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

it('REQ-3 REQ-4 keeps the same signed-in user and tenant throughout a settings-driven instance swap', async () => {
  const config = { url: 'https://auth.example.com', appId: 'app-a', parseQueryParams: false };
  const claims = { sub: 'user-1', aud: [config.appId] };
  const tenant = { id: 'workspace', name: 'Workspace' };
  new Passflow(config).setTokens({
    access_token: jwt({ ...claims, type: 'access' }),
    refresh_token: jwt({ ...claims, type: 'refresh' }),
    id_token: jwt({ ...claims, email: 'ada@example.com', tenants: [{ ...tenant, roles: ['member'], groups: [] }] }),
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(Passflow.prototype, 'getAppSettings').mockResolvedValue({
    name: 'Ready',
    auth_strategies: [],
    defaults: { scopes: ['openid', 'email', 'profile', 'tenant:all'] },
  } as unknown as AppSettings);
  const frames: Array<{
    instance: ReturnType<typeof usePassflow>;
    user: ReturnType<typeof useUser>;
    membership: ReturnType<typeof useMembership>;
  }> = [];
  const Probe = () => {
    useAppSettings();
    frames.push({ instance: usePassflow(), user: useUser(), membership: useMembership() });
    return null;
  };
  render(
    <PassflowProvider {...config} signInRequired={false}>
      <Probe />
    </PassflowProvider>,
  );
  await waitFor(() => expect(new Set(frames.map((frame) => frame.instance)).size).toBeGreaterThan(1));
  for (const frame of frames) {
    expect(frame.user).toMatchObject({ id: claims.sub, email: 'ada@example.com' });
    expect(frame.membership?.tenants.map((entry) => entry.tenant)).toEqual([tenant]);
  }
});
