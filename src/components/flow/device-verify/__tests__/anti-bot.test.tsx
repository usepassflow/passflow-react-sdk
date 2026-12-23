import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoginScreenProps } from '@/components/ui';
import type { DeviceVerifyInfo, UseDeviceVerifyProps } from '@/hooks/use-device-verify';
import { DeviceVerifyFlow } from '..';

const rendered = vi.hoisted(() => ({ props: [] as LoginScreenProps[] }));
const device = vi.hoisted(() => ({ info: null as DeviceVerifyInfo | null, confirmWithPasskey: vi.fn() }));

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  LoginScreen: (props: LoginScreenProps) => {
    rendered.props.push(props);
    return null;
  },
}));

vi.mock('@/hooks/use-passflow', () => ({
  usePassflow: () => ({ subscribe: vi.fn(), unsubscribe: vi.fn(), setAntiBotTokenProvider: vi.fn() }),
}));

vi.mock('@/hooks/use-device-verify', () => ({
  useDeviceVerify: (): UseDeviceVerifyProps => ({
    status: 'ready',
    info: device.info,
    grantedScopes: [],
    requiredScopes: [],
    claims: [],
    awaitsApproval: false,
    noScopeOn: false,
    toggleScope: vi.fn(),
    error: null,
    email: null,
    isAuthenticated: false,
    isSecondFactorPending: false,
    secondFactorMethods: [],
    submitCode: vi.fn(),
    signInWithPassword: vi.fn(),
    signInWithPasskey: vi.fn(),
    approve: vi.fn(),
    confirmWithPassword: vi.fn(),
    confirmWithPasskey: device.confirmWithPasskey,
    submitSecondFactor: vi.fn(),
    clearError: vi.fn(),
  }),
}));

const info = (settings: Partial<DeviceVerifyInfo>): DeviceVerifyInfo => ({
  mode: 'full_login',
  user_code: 'WDJB-MJHT',
  app_name: 'Passflow CLI',
  csrf_token: 'csrf-1',
  methods: { password: true, passkey: false },
  ...settings,
});

const lastScreen = async () => {
  await waitFor(() => expect(rendered.props.length).toBeGreaterThan(0));
  return rendered.props[rendered.props.length - 1];
};

describe('DeviceVerifyFlow human check', () => {
  afterEach(() => {
    cleanup();
    rendered.props = [];
    device.confirmWithPasskey.mockReset();
  });

  it('leaves the passkey to the button when a vendor check must answer first', async () => {
    device.info = info({
      mode: 'passkey',
      bot_mode: 'human_only',
      anti_bot: { provider: 'turnstile', site_key: '1x00000000000000000000AA' },
    });
    render(<DeviceVerifyFlow />);
    await lastScreen();

    expect(device.confirmWithPasskey).not.toHaveBeenCalled();
  });

  it('still starts the passkey on its own with the built-in check, which needs no widget', async () => {
    device.info = info({ mode: 'passkey', bot_mode: 'human_only', anti_bot: { provider: 'builtin' } });
    render(<DeviceVerifyFlow />);

    await waitFor(() => expect(device.confirmWithPasskey).toHaveBeenCalledTimes(1));
  });

  it('shows the built-in check for an app that only lets humans sign in', async () => {
    device.info = info({ bot_mode: 'human_only', anti_bot: { provider: 'builtin' } });
    render(<DeviceVerifyFlow />);

    expect((await lastScreen()).antiBot).toEqual({ provider: 'builtin', solving: false });
  });

  it('shows the Turnstile widget with the site key the page was given', async () => {
    device.info = info({ bot_mode: 'human_only', anti_bot: { provider: 'turnstile', site_key: '1x00000000000000000000AA' } });
    render(<DeviceVerifyFlow />);

    expect((await lastScreen()).antiBot).toMatchObject({ provider: 'turnstile', siteKey: '1x00000000000000000000AA' });
  });

  it('shows no check for an app that lets bots in', async () => {
    device.info = info({ bot_mode: 'bot_friendly' });
    render(<DeviceVerifyFlow />);

    expect((await lastScreen()).antiBot).toBeUndefined();
  });
});
