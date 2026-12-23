import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { getDeviceLoginScreenProps } from '@/components/flow/device-verify/screen';
import { useDeviceVerify, type DeviceVerifyInfo } from '@/hooks/use-device-verify';
import { claimsReceived } from '@/utils/claim-disclosure';
import { calls, credentials, openPage, provider, settings } from './support/hosted-page';
import { scenario } from './support/hosted-scenarios';

async function device() {
  const net = openPage('/web/device', '?user_code=WDJB-MJHT');
  const info: DeviceVerifyInfo = {
    mode: 'consent', user_code: 'WDJB-MJHT', app_name: 'Notes', csrf_token: 'csrf',
    methods: { password: true, passkey: true }, scopes: ['openid'], claims: [],
    scope_metadata: [{ scope: 'openid', label: 'Sign in', description: '', required: true }],
  };
  net.endpoints.set('/oidc/device/info', { data: info });
  net.endpoints.set('/oidc/device/authenticate', {
    data: { approval_ticket: 'ticket', email: credentials.email, device_mode: 'consent', required_scopes: ['openid'] },
  });
  net.endpoints.set('/oidc/device/approve', { data: { approved: true } });
  const { result } = renderHook(useDeviceVerify, { wrapper: provider() });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  return { net, result, info };
}

it(scenario('Passkey approval') + ': review takes precedence over offering credentials again', async () => {
  const { result, info } = await device();
  const screen = getDeviceLoginScreenProps({
    ...result.current, status: 'signed_in', isAuthenticated: true, awaitsApproval: true,
    info: { ...info, mode: 'passkey' },
  });
  expect(screen?.state).toMatchObject({ kind: 'device-approval', stopped: true });
});

it(scenario('Missing disclosure') + ': waits for explicit approval even after an empty preview', async () => {
  const { net, result } = await device();
  await act(() => result.current.confirmWithPassword(credentials.email, credentials.password));
  expect(result.current).toMatchObject({ status: 'signed_in', isAuthenticated: true, awaitsApproval: true });
  expect(calls(net, '/oidc/device/approve')).toEqual([]);
  await act(() => result.current.approve());
  expect(calls(net, '/oidc/device/approve').map(({ body }) => body.approval_ticket)).toEqual(['ticket']);
  expect(result.current.status).toBe('done');
});

it(scenario('Resource labels') + ': repeated email lines name the matching resource', () => {
  const resources = [
    { uri: 'https://one.example', name: 'Calendar' },
    { uri: 'https://two.example', name: 'Inbox' },
  ];
  const claims = resources.map(({ uri }) => ({
    name: 'email', kind: 'access_list', resource: uri, entry: uri + ':email',
  }));
  const lines = claimsReceived(claims, [], [], [...resources].reverse());
  expect(lines).toHaveLength(2);
  for (const { uri, name } of resources) {
    const label = lines?.find(({ entry }) => entry === uri + ':email')?.label;
    expect(label).toContain('email');
    expect(label).toContain(name);
  }
  expect(lines?.[0]?.label).not.toBe(lines?.[1]?.label);
});
